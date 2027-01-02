"""Org Spendings (P&L), Promo Codes & Affiliates, and GST Payments CSV export."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.admin_auth import record_admin_audit, require_admin
from app.core.database import get_db
from app.models.admin_ops import OrgExpense, PromoCode, PromoRedemption
from app.models.billing import AIUsageLog, Payment
from app.models.user import Profile
from app.services.admin_billing_service import PAYU_FEE_RATE

router = APIRouter()


class OrgExpenseCreate(BaseModel):
    month_key: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    category: str = "Other"
    vendor: str
    amount_inr: float = Field(..., ge=0)
    is_recurring: bool = False
    note: str | None = None


class PromoCreateRequest(BaseModel):
    code: str
    discount_type: Literal["percent", "flat", "trial_days"] = "percent"
    discount_value: float = Field(..., gt=0)
    max_redemptions: int | None = Field(default=None, ge=1)
    expires_at: datetime | None = None
    applicable_plans: list[str] = Field(default_factory=list)
    creator_tag: str | None = None
    note: str | None = None


class PromoPatchRequest(BaseModel):
    is_active: bool | None = None
    max_redemptions: int | None = Field(default=None, ge=1)
    expires_at: datetime | None = None
    note: str | None = None


def _serialize_expense(row: OrgExpense) -> dict:
    return {
        "id": str(row.id),
        "month_key": row.month_key,
        "category": row.category,
        "vendor": row.vendor,
        "amount_inr": float(row.amount_inr or 0),
        "is_recurring": bool(row.is_recurring),
        "note": row.note,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _serialize_promo(row: PromoCode) -> dict:
    plans = []
    if row.applicable_plans:
        try:
            plans = json.loads(row.applicable_plans)
        except (ValueError, TypeError):
            plans = []
    return {
        "id": str(row.id),
        "code": row.code,
        "discount_type": row.discount_type,
        "discount_value": float(row.discount_value or 0),
        "max_redemptions": row.max_redemptions,
        "redeemed_count": int(row.redeemed_count or 0),
        "expires_at": row.expires_at.isoformat() if row.expires_at else None,
        "applicable_plans": plans,
        "creator_tag": row.creator_tag,
        "is_active": bool(row.is_active),
        "note": row.note,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


# ── Org Spendings (P&L) ────────────────────────────────────────────────────────

@router.get("/spendings")
def list_spendings(
    month_key: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(OrgExpense)
    if month_key:
        q = q.filter(OrgExpense.month_key == month_key)
    rows = q.order_by(OrgExpense.month_key.desc(), OrgExpense.created_at.desc()).all()

    # Build monthly P&L series (auto-include AI spend + Razorpay 2% fee + manual expenses)
    months: dict[str, dict] = {}
    for p in db.query(Payment).filter(Payment.status == "captured").all():
        dt = p.paid_at or p.created_at
        if not dt:
            continue
        mk = dt.strftime("%Y-%m")
        m = months.setdefault(mk, {"month_key": mk, "revenue_inr": 0.0, "ai_spend_inr": 0.0, "razorpay_fees_inr": 0.0, "infra_inr": 0.0})
        amt = float(p.amount_inr or 0)
        m["revenue_inr"] = round(m["revenue_inr"] + amt, 2)
        m["razorpay_fees_inr"] = round(m["razorpay_fees_inr"] + amt * PAYU_FEE_RATE, 2)

    for ai in db.query(AIUsageLog).all():
        if not ai.created_at:
            continue
        mk = ai.created_at.strftime("%Y-%m")
        m = months.setdefault(mk, {"month_key": mk, "revenue_inr": 0.0, "ai_spend_inr": 0.0, "razorpay_fees_inr": 0.0, "infra_inr": 0.0})
        m["ai_spend_inr"] = round(m["ai_spend_inr"] + float(ai.estimated_cost_inr or 0), 2)

    for ex in db.query(OrgExpense).all():
        mk = ex.month_key
        m = months.setdefault(mk, {"month_key": mk, "revenue_inr": 0.0, "ai_spend_inr": 0.0, "razorpay_fees_inr": 0.0, "infra_inr": 0.0})
        m["infra_inr"] = round(m["infra_inr"] + float(ex.amount_inr or 0), 2)

    pnl = []
    for mk in sorted(months.keys()):
        item = months[mk]
        burn = round(item["ai_spend_inr"] + item["razorpay_fees_inr"] + item["infra_inr"], 2)
        pnl.append({**item, "total_burn_inr": burn, "net_inr": round(item["revenue_inr"] - burn, 2)})

    active_users = max(1, int(db.query(func.count(Profile.id)).scalar() or 1))
    current_mk = month_key or datetime.now(timezone.utc).strftime("%Y-%m")
    current_burn = next((x["total_burn_inr"] for x in pnl if x["month_key"] == current_mk), 0.0)

    return {
        "expenses": [_serialize_expense(r) for r in rows],
        "monthly_pnl": pnl[-12:],
        "cost_per_active_user_inr": round(current_burn / active_users, 2),
        "active_users_count": active_users,
    }


@router.post("/spendings")
def create_spending(
    payload: OrgExpenseCreate,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = OrgExpense(
        month_key=payload.month_key,
        category=payload.category.strip() or "Other",
        vendor=payload.vendor.strip(),
        amount_inr=Decimal(str(round(payload.amount_inr, 2))),
        is_recurring=payload.is_recurring,
        note=payload.note,
        created_by=current_user["user_id"],
    )
    db.add(row)
    db.flush()
    record_admin_audit(
        db,
        admin_user=current_user,
        action="SPENDING_CREATE",
        target_type="org_expense",
        target_id=str(row.id),
        diff_note={"month_key": row.month_key, "vendor": row.vendor, "amount_inr": payload.amount_inr},
    )
    db.commit()
    db.refresh(row)
    return {"status": "ok", "expense": _serialize_expense(row)}


@router.put("/spendings/{expense_id}")
def update_spending(
    expense_id: str,
    payload: OrgExpenseCreate,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(OrgExpense).filter(OrgExpense.id == expense_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Expense not found")
    row.month_key = payload.month_key
    row.category = payload.category.strip() or "Other"
    row.vendor = payload.vendor.strip()
    row.amount_inr = Decimal(str(round(payload.amount_inr, 2)))
    row.is_recurring = payload.is_recurring
    row.note = payload.note
    record_admin_audit(
        db,
        admin_user=current_user,
        action="SPENDING_UPDATE",
        target_type="org_expense",
        target_id=str(row.id),
        diff_note={"vendor": row.vendor, "amount_inr": payload.amount_inr},
    )
    db.commit()
    db.refresh(row)
    return {"status": "ok", "expense": _serialize_expense(row)}


@router.get("/spendings/gcp-status")
def get_gcp_billing_sync_status(
    current_user: dict = Depends(require_admin),
):
    from app.services.gcp_billing_sync_service import gcp_billing_status

    return gcp_billing_status()


@router.post("/spendings/sync-gcp")
def sync_gcp_billing(
    month_key: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    from app.services.gcp_billing_sync_service import sync_gcp_billing_to_expenses

    try:
        res = sync_gcp_billing_to_expenses(db, month_key=month_key, admin_user_id=current_user["user_id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        err_name = exc.__class__.__name__
        err_msg = str(exc)
        if err_name == "DefaultCredentialsError":
            detail = (
                "No Google Cloud credentials found. Run `gcloud auth application-default login` locally, "
                "set GCP_BILLING_SERVICE_ACCOUNT_JSON, or run this sync from the GCP VM."
            )
            raise HTTPException(status_code=503, detail=detail) from exc
        if err_name == "NotFound" or "Not found: Table" in err_msg:
            detail = (
                "BigQuery export table does not exist yet. GCP's first Standard usage cost export "
                "usually takes a few hours (up to 24h) to populate after enabling Billing Export."
            )
            raise HTTPException(status_code=404, detail=detail) from exc
        if err_name in ("Forbidden", "PermissionDenied"):
            detail = (
                "BigQuery permission denied. Confirm the active service account/user has "
                "BigQuery Data Viewer and BigQuery Job User roles on the project."
            )
            raise HTTPException(status_code=403, detail=detail) from exc
        raise HTTPException(status_code=502, detail=f"GCP billing sync failed: {err_name}") from exc

    record_admin_audit(
        db,
        admin_user=current_user,
        action="SPENDING_GCP_SYNC",
        target_type="org_expense",
        target_id=res["month_key"],
        diff_note={"synced_rows": res["synced_rows"], "total_inr": res["total_inr"]},
    )
    db.commit()
    return {"status": "ok", **res}


@router.delete("/spendings/{expense_id}")
def delete_spending(
    expense_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(OrgExpense).filter(OrgExpense.id == expense_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Expense not found")
    vendor = row.vendor
    amt = float(row.amount_inr or 0)
    db.delete(row)
    record_admin_audit(
        db,
        admin_user=current_user,
        action="SPENDING_DELETE",
        target_type="org_expense",
        target_id=expense_id,
        diff_note={"vendor": vendor, "amount_inr": amt},
    )
    db.commit()
    return {"status": "ok", "deleted_id": expense_id}


# ── Promo Codes & Creator Affiliates ───────────────────────────────────────────

@router.get("/promos")
def list_promos(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    promos = db.query(PromoCode).order_by(PromoCode.created_at.desc()).all()
    redemptions = db.query(PromoRedemption).order_by(PromoRedemption.created_at.desc()).limit(200).all()

    affiliate_summary: dict[str, dict] = {}
    for r in redemptions:
        tag = r.creator_tag or "direct"
        agg = affiliate_summary.setdefault(tag, {"creator_tag": tag, "redemptions": 0, "total_discount_inr": 0.0})
        agg["redemptions"] += 1
        agg["total_discount_inr"] = round(agg["total_discount_inr"] + float(r.discount_inr or 0), 2)

    return {
        "promos": [_serialize_promo(p) for p in promos],
        "redemptions": [
            {
                "id": str(r.id),
                "code": r.code,
                "user_id": r.user_id,
                "plan_id": r.plan_id,
                "discount_inr": float(r.discount_inr or 0),
                "creator_tag": r.creator_tag,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in redemptions
        ],
        "affiliates": sorted(affiliate_summary.values(), key=lambda x: x["redemptions"], reverse=True),
    }


@router.post("/promos")
def create_promo(
    payload: PromoCreateRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    clean_code = payload.code.strip().upper()
    if not clean_code or " " in clean_code:
        raise HTTPException(status_code=400, detail="Promo code must be non-empty without spaces.")
    if db.query(PromoCode).filter(PromoCode.code == clean_code).first():
        raise HTTPException(status_code=409, detail=f"Promo code '{clean_code}' already exists.")
    if payload.discount_type == "percent" and payload.discount_value > 100:
        raise HTTPException(status_code=400, detail="Percent discount cannot exceed 100.")

    row = PromoCode(
        code=clean_code,
        discount_type=payload.discount_type,
        discount_value=Decimal(str(round(payload.discount_value, 2))),
        max_redemptions=payload.max_redemptions,
        expires_at=payload.expires_at,
        applicable_plans=json.dumps(payload.applicable_plans) if payload.applicable_plans else None,
        creator_tag=payload.creator_tag.strip() if payload.creator_tag else None,
        note=payload.note,
        is_active=True,
        created_by=current_user["user_id"],
    )
    db.add(row)
    db.flush()
    record_admin_audit(
        db,
        admin_user=current_user,
        action="PROMO_CREATE",
        target_type="promo_code",
        target_id=str(row.id),
        diff_note={"code": clean_code, "type": payload.discount_type, "value": payload.discount_value, "creator_tag": row.creator_tag},
    )
    db.commit()
    db.refresh(row)
    return {"status": "ok", "promo": _serialize_promo(row)}


@router.patch("/promos/{promo_id}")
def update_promo(
    promo_id: str,
    payload: PromoPatchRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PromoCode).filter(PromoCode.id == promo_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Promo code not found")
    if payload.is_active is not None:
        row.is_active = payload.is_active
    if payload.max_redemptions is not None:
        row.max_redemptions = payload.max_redemptions
    if payload.expires_at is not None:
        row.expires_at = payload.expires_at
    if payload.note is not None:
        row.note = payload.note

    record_admin_audit(
        db,
        admin_user=current_user,
        action="PROMO_UPDATE",
        target_type="promo_code",
        target_id=str(row.id),
        diff_note={"code": row.code, "is_active": row.is_active},
    )
    db.commit()
    db.refresh(row)
    return {"status": "ok", "promo": _serialize_promo(row)}


@router.delete("/promos/{promo_id}")
def delete_promo(
    promo_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PromoCode).filter(PromoCode.id == promo_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Promo code not found")
    code = row.code
    db.delete(row)
    record_admin_audit(
        db,
        admin_user=current_user,
        action="PROMO_DELETE",
        target_type="promo_code",
        target_id=promo_id,
        diff_note={"code": code},
    )
    db.commit()
    return {"status": "ok", "deleted_id": promo_id}


# ── GST Payments CSV Export ────────────────────────────────────────────────────

@router.get("/payments/export.csv")
def export_payments_csv(
    status: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """GST-ready CSV export (18% GST inclusive breakdown)."""
    q = db.query(Payment)
    if status and status != "all":
        q = q.filter(Payment.status == status)
    if date_from:
        try:
            dt_from = datetime.fromisoformat(date_from).replace(tzinfo=timezone.utc)
            q = q.filter(Payment.created_at >= dt_from)
        except ValueError:
            pass
    if date_to:
        try:
            dt_to = datetime.fromisoformat(date_to).replace(tzinfo=timezone.utc)
            q = q.filter(Payment.created_at <= dt_to)
        except ValueError:
            pass

    rows = q.order_by(Payment.created_at.desc()).all()
    profiles = {p.user_id: p for p in db.query(Profile).all()}

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "date",
        "txn_id",
        "razorpay_payment_id",
        "user_email",
        "plan_id",
        "promo_code",
        "discount_inr",
        "gross_amount_inr",
        "taxable_value_inr",
        "gst_18pct_inr",
        "status",
    ])
    for r in rows:
        gross = round(float(r.amount_inr or 0), 2)
        taxable = round(gross / 1.18, 2)
        gst = round(gross - taxable, 2)
        prof = profiles.get(r.user_id)
        writer.writerow([
            (r.paid_at or r.created_at).isoformat() if (r.paid_at or r.created_at) else "",
            r.provider_txn_id or "",
            r.razorpay_payment_id or "",
            prof.email if prof else r.user_id,
            r.plan_id,
            r.promo_code or "",
            round(float(r.discount_inr or 0), 2),
            gross,
            taxable,
            gst,
            r.status,
        ])

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="pocketfi_gst_payments.csv"'},
    )
