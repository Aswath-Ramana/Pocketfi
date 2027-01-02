"""Admin Operations Command Center API package.

Every route mounted on `router` is strictly gated by `require_admin`.
"""

from __future__ import annotations

from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.admin_auth import record_admin_audit, require_admin
from app.core.database import get_db
from app.models.billing import BillingPricingConfig, UserPricingOverride
from app.models.finance import Account, Transaction
from app.models.user import Profile, SystemLog
from app.schemas.user import ProfileResponse
from app.services.admin_billing_service import (
    admin_update_user_plan,
    build_company_overview,
    list_admin_payments,
    list_admin_user_billing,
)
from app.services.admin_insights_service import build_admin_company_insights
from app.services.billing_pricing_service import (
    get_or_create_pricing_config,
    pricing_config_payload,
    update_pricing_config,
    update_user_pricing_override,
    user_pricing_payload,
)
from app.services.erasure_service import erase_user_data
from app.services.user_data_service import reset_user_data, resolve_profile_by_identifier

from app.api.v1.admin import ai_ops, overview, spendings_promos, support_system

router = APIRouter(
    prefix="/admin",
    tags=["Admin Console"],
    dependencies=[Depends(require_admin)],
)

# Mount modular sub-routers (inherit require_admin dependency)
router.include_router(overview.router)
router.include_router(ai_ops.router)
router.include_router(spendings_promos.router)
router.include_router(support_system.router)


class AdminPlanUpdateRequest(BaseModel):
    action: Literal[
        "grant_wealth",
        "revoke_wealth",
        "set_free",
        "grant_trial",
        "set_plan",
        "grant_pro_trial",
        "revoke_to_free",
    ]
    plan_id: str | None = "pro_annual"
    note: str | None = None


class AdminPricingConfigRequest(BaseModel):
    pro_monthly_inr: float | None = Field(default=None, ge=1, le=100000)
    pro_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    pro_lifetime_inr: float | None = Field(default=None, ge=1, le=100000)
    wealth_monthly_inr: float | None = Field(default=None, ge=1, le=100000)
    wealth_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    founder_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    founder_lifetime_inr: float | None = Field(default=None, ge=1, le=100000)
    trial_days: int | None = Field(default=None, ge=0, le=90)
    founder_seat_cap: int | None = Field(default=None, ge=1, le=100000)
    note: str | None = None


class AdminUserPricingRequest(BaseModel):
    pro_monthly_inr: float | None = Field(default=None, ge=1, le=100000)
    pro_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    pro_lifetime_inr: float | None = Field(default=None, ge=1, le=100000)
    wealth_monthly_inr: float | None = Field(default=None, ge=1, le=100000)
    wealth_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    founder_annual_inr: float | None = Field(default=None, ge=1, le=100000)
    founder_lifetime_inr: float | None = Field(default=None, ge=1, le=100000)
    note: str | None = None


@router.get("/users", response_model=List[ProfileResponse])
def list_all_users(
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return db.query(Profile).order_by(Profile.created_at.desc()).offset(offset).limit(limit).all()


@router.post("/users/{target_user_id}/reset-data")
def reset_user_data_admin(
    target_user_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    result = reset_user_data(db, target_user_id)
    db.add(
        SystemLog(
            user_id=current_user["user_id"],
            action="ADMIN_RESET_USER_DATA",
            details=f"Admin reset data for user_id={result['target_user_id']} email={result['target_email']}",
        )
    )
    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_RESET_DATA",
        target_type="user",
        target_id=result["target_user_id"],
        diff_note={"target_email": result["target_email"]},
    )
    db.commit()
    return result


@router.delete("/users/{target_user_id}")
def delete_user_profile_admin(
    target_user_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    profile = resolve_profile_by_identifier(db, target_user_id)
    user_id = profile.user_id
    clean_email = profile.email.lower().strip()
    target_name = profile.name

    erase_user_data(db, user_id, clean_email)

    db.add(
        SystemLog(
            user_id=current_user["user_id"],
            action="ADMIN_DELETE_USER",
            details=f"Admin deleted user_id={user_id} email={clean_email}",
        )
    )
    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_DELETE",
        target_type="user",
        target_id=user_id,
        diff_note={"target_email": clean_email, "target_name": target_name},
    )
    db.commit()

    return {
        "status": "success",
        "message": f"User profile and all associated data for '{target_name}' ({clean_email}) deleted successfully.",
        "target_user_id": user_id,
    }


@router.get("/health")
def system_health(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_users = db.query(Profile).count()
    total_txs = db.query(Transaction).count()
    total_accs = db.query(Account).count()

    return {
        "status": "HEALTHY",
        "service": "PocketFi API",
        "total_users": total_users,
        "total_transactions": total_txs,
        "total_accounts": total_accs,
        "database": "PostgreSQL Operational",
    }


@router.post("/seed-demo-data")
def seed_demo_data(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    acc1 = Account(user_id=user_id, name="HDFC Salary Account", type="bank", balance=450000.00)
    acc2 = Account(user_id=user_id, name="ICICI Savings Account", type="bank", balance=1370500.00)
    acc3 = Account(user_id=user_id, name="Credit Card (Regalia)", type="credit_card", balance=-45000.00)
    db.add_all([acc1, acc2, acc3])
    record_admin_audit(
        db,
        admin_user=current_user,
        action="SEED_DEMO_DATA",
        target_type="system",
        target_id=user_id,
        diff_note={"accounts_added": 3},
    )
    db.commit()
    return {"message": "Demo financial accounts seeded successfully", "status": "success"}


@router.get("/billing/overview")
def admin_billing_overview(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return build_company_overview(db)


@router.get("/billing/payments")
def admin_billing_payments(
    limit: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return {"payments": list_admin_payments(db, limit=limit)}


@router.get("/billing/users")
def admin_billing_users(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return {"users": list_admin_user_billing(db)}


@router.post("/billing/users/{target_user_id}/plan")
def admin_set_user_plan(
    target_user_id: str,
    payload: AdminPlanUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    try:
        return admin_update_user_plan(
            db,
            target_user_id=target_user_id,
            action=payload.action,
            plan_id=payload.plan_id,
            admin_user_id=current_user["user_id"],
            admin_email=current_user.get("email"),
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/billing/insights")
async def admin_billing_insights(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return await build_admin_company_insights(db, current_user["user_id"])


@router.get("/billing/pricing")
def admin_get_billing_pricing(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row: BillingPricingConfig = get_or_create_pricing_config(db)
    overrides_rows = db.query(UserPricingOverride).all()
    profiles = {p.user_id: p.email for p in db.query(Profile).all()}
    cfg = pricing_config_payload(row)
    cfg["pro_monthly_inr"] = cfg.get("pro_monthly_inr") or cfg.get("wealth_monthly_inr") or 49
    cfg["pro_annual_inr"] = cfg.get("pro_annual_inr") or cfg.get("wealth_annual_inr") or 499
    cfg["pro_lifetime_inr"] = cfg.get("pro_lifetime_inr") or cfg.get("founder_lifetime_inr") or 999
    cfg["founder_seat_cap"] = int(row.founder_seat_cap or 200)
    cfg["founder_seats_claimed"] = int(row.founder_seats_claimed or 0)
    overrides = []
    for ov in overrides_rows:
        item = user_pricing_payload(ov) or {}
        item["user_id"] = ov.user_id
        item["email"] = profiles.get(ov.user_id, ov.user_id)
        item["pro_monthly_inr"] = float(ov.wealth_monthly_inr) if ov.wealth_monthly_inr is not None else None
        item["pro_annual_inr"] = float(ov.wealth_annual_inr) if ov.wealth_annual_inr is not None else None
        item["pro_lifetime_inr"] = float(ov.founder_lifetime_inr) if ov.founder_lifetime_inr is not None else None
        item["note"] = ov.note
        overrides.append(item)

    return {
        "config": cfg,
        "overrides": overrides,
        "catalog": {
            "pro_monthly_inr": 49,
            "pro_annual_inr": 499,
            "pro_lifetime_inr": 999,
            "founder_seat_cap": int(row.founder_seat_cap or 200),
            "founder_seats_claimed": int(row.founder_seats_claimed or 0),
        },
    }


@router.put("/billing/pricing")
def admin_update_billing_pricing(
    payload: AdminPricingConfigRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    monthly_val = payload.pro_monthly_inr if payload.pro_monthly_inr is not None else payload.wealth_monthly_inr
    annual_val = payload.pro_annual_inr if payload.pro_annual_inr is not None else payload.wealth_annual_inr
    lifetime_val = payload.pro_lifetime_inr if payload.pro_lifetime_inr is not None else payload.founder_lifetime_inr
    row = update_pricing_config(
        db,
        admin_user_id=current_user["user_id"],
        wealth_monthly_inr=monthly_val,
        wealth_annual_inr=annual_val,
        founder_annual_inr=payload.founder_annual_inr,
        founder_lifetime_inr=lifetime_val,
    )
    if payload.founder_seat_cap is not None:
        row.founder_seat_cap = payload.founder_seat_cap
    db.add(
        SystemLog(
            user_id=current_user["user_id"],
            action="ADMIN_PRICING_UPDATE",
            details=(
                f"pro_monthly={monthly_val} pro_annual={annual_val} "
                f"pro_lifetime={lifetime_val} seat_cap={payload.founder_seat_cap} note={payload.note or ''}"
            ),
        )
    )
    record_admin_audit(
        db,
        admin_user=current_user,
        action="PRICING_CONFIG_UPDATE",
        target_type="billing_pricing",
        target_id="global",
        diff_note={
            "pro_monthly_inr": monthly_val,
            "pro_annual_inr": annual_val,
            "pro_lifetime_inr": lifetime_val,
            "founder_seat_cap": payload.founder_seat_cap,
            "note": payload.note or "",
        },
    )
    db.commit()
    return {"status": "ok", "config": pricing_config_payload(row)}


@router.get("/billing/users/{target_user_id}/pricing")
def admin_get_user_pricing(
    target_user_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    override = db.query(UserPricingOverride).filter(UserPricingOverride.user_id == target_user_id).first()
    return {"pricing": user_pricing_payload(override)}


def _save_user_pricing_override(
    target_user_id: str,
    payload: AdminUserPricingRequest,
    current_user: dict,
    db: Session,
):
    try:
        monthly_val = payload.pro_monthly_inr if payload.pro_monthly_inr is not None else payload.wealth_monthly_inr
        annual_val = payload.pro_annual_inr if payload.pro_annual_inr is not None else payload.wealth_annual_inr
        lifetime_val = payload.pro_lifetime_inr if payload.pro_lifetime_inr is not None else payload.founder_lifetime_inr
        row = update_user_pricing_override(
            db,
            target_user_id=target_user_id,
            admin_user_id=current_user["user_id"],
            wealth_monthly_inr=monthly_val,
            wealth_annual_inr=annual_val,
            founder_annual_inr=payload.founder_annual_inr,
            founder_lifetime_inr=lifetime_val,
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    db.add(
        SystemLog(
            user_id=current_user["user_id"],
            action="ADMIN_USER_PRICING_UPDATE",
            details=f"target={target_user_id} note={payload.note or ''}",
        )
    )
    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_PRICING_OVERRIDE",
        target_type="user",
        target_id=target_user_id,
        diff_note={
            "pro_monthly_inr": monthly_val,
            "pro_annual_inr": annual_val,
            "pro_lifetime_inr": lifetime_val,
            "note": payload.note or "",
        },
    )
    db.commit()
    return {"status": "ok", "pricing": user_pricing_payload(row)}


@router.post("/billing/users/{target_user_id}/pricing")
def admin_set_user_pricing_post(
    target_user_id: str,
    payload: AdminUserPricingRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return _save_user_pricing_override(target_user_id, payload, current_user, db)


@router.put("/billing/users/{target_user_id}/pricing")
def admin_set_user_pricing_put(
    target_user_id: str,
    payload: AdminUserPricingRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return _save_user_pricing_override(target_user_id, payload, current_user, db)
