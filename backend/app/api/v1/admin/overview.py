"""Executive Overview & User Activity endpoints (aggregate counts only — zero PII financial leaks)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.admin_auth import normalize_plan_id, normalize_plan_label, record_admin_audit, require_admin
from app.core.config import settings
from app.core.database import get_db
from app.models.admin_ops import OrgExpense
from app.models.billing import AIUsageLog, BillingPricingConfig, Payment, UserEntitlement
from app.models.finance import Account, Budget, Goal, Transaction, UsageCounter
from app.models.user import Profile, SupportTicket, UserSubscription
from app.services.admin_billing_service import PAYU_FEE_RATE, build_company_overview

router = APIRouter()


class UserFlagsRequest(BaseModel):
    beta_flags: dict[str, bool]
    note: str | None = None


class UserStatusRequest(BaseModel):
    status: str  # active | suspended
    note: str | None = None


@router.get("/executive-summary")
def get_executive_summary(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Unified SaaS Executive Overview: MRR, ARR, Net Revenue, Burn, Margin %, Founder Seats, DAU/WAU/MAU, Funnel, Trends, Canaries."""
    now = datetime.now(timezone.utc)
    month_key = now.strftime("%Y-%m")
    overview = build_company_overview(db)

    rev = overview["revenue"]
    costs = overview["costs"]

    # Manual monthly infra/SaaS expenses
    manual_burn_month = float(
        db.query(func.coalesce(func.sum(OrgExpense.amount_inr), 0))
        .filter(OrgExpense.month_key == month_key)
        .scalar()
        or 0
    )
    ai_cost_month = float(costs.get("ai_cost_this_month_inr", 0))
    rzp_fees_month = float(costs.get("payu_fees_this_month_inr", 0))
    total_burn_month = round(manual_burn_month + ai_cost_month + rzp_fees_month, 2)
    net_revenue_month = round(float(rev.get("this_month_inr", 0)) - total_burn_month, 2)
    rev_month = float(rev.get("this_month_inr", 0))
    gross_margin_pct = round(((rev_month - ai_cost_month - rzp_fees_month) / rev_month * 100), 1) if rev_month > 0 else 0.0

    # Founder seats
    cfg = db.query(BillingPricingConfig).first()
    founder_cap = int(cfg.founder_seat_cap) if cfg and cfg.founder_seat_cap else 200
    founder_claimed = int(
        cfg.founder_seats_claimed
        if cfg and cfg.founder_seats_claimed
        else db.query(Profile).filter(Profile.founder_member == True).count()  # noqa: E712
    )

    # Active users (DAU/WAU/MAU) via last_active_at or updated_at fallback
    profiles = db.query(Profile).all()
    total_users = len(profiles)
    d1 = now - timedelta(days=1)
    d7 = now - timedelta(days=7)
    d30 = now - timedelta(days=30)

    def _ts(dt: datetime | None) -> datetime | None:
        if not dt:
            return None
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

    dau = sum(1 for p in profiles if (_ts(p.last_active_at or p.updated_at) or datetime.min.replace(tzinfo=timezone.utc)) >= d1)
    wau = sum(1 for p in profiles if (_ts(p.last_active_at or p.updated_at) or datetime.min.replace(tzinfo=timezone.utc)) >= d7)
    mau = sum(1 for p in profiles if (_ts(p.last_active_at or p.updated_at) or datetime.min.replace(tzinfo=timezone.utc)) >= d30)

    # Activation Funnel (aggregate distinct user counts)
    users_with_account = int(db.query(func.count(func.distinct(Account.user_id))).scalar() or 0)
    users_with_txn = int(db.query(func.count(func.distinct(Transaction.user_id))).scalar() or 0)
    users_with_ai = int(db.query(func.count(func.distinct(AIUsageLog.user_id))).scalar() or 0)
    paid_users = int(db.query(func.count(func.distinct(Payment.user_id))).filter(Payment.status == "captured").scalar() or 0)

    funnel = [
        {"stage": "Signed Up", "count": total_users},
        {"stage": "Added Account", "count": users_with_account},
        {"stage": "Added Txn / Import", "count": users_with_txn},
        {"stage": "Used Arthur AI", "count": users_with_ai},
        {"stage": "Paid Pro", "count": paid_users},
    ]

    # 30-day daily signup / active / paid trend
    trend_days = [(now - timedelta(days=i)).date() for i in range(29, -1, -1)]
    signup_by_day: dict[str, int] = {d.isoformat(): 0 for d in trend_days}
    active_by_day: dict[str, int] = {d.isoformat(): 0 for d in trend_days}
    paid_by_day: dict[str, int] = {d.isoformat(): 0 for d in trend_days}

    for p in profiles:
        cd = _ts(p.created_at)
        if cd and cd.date().isoformat() in signup_by_day:
            signup_by_day[cd.date().isoformat()] += 1
        ad = _ts(p.last_active_at or p.updated_at)
        if ad and ad.date().isoformat() in active_by_day:
            active_by_day[ad.date().isoformat()] += 1

    for pm in db.query(Payment).filter(Payment.status == "captured").all():
        pd = _ts(pm.paid_at or pm.created_at)
        if pd and pd.date().isoformat() in paid_by_day:
            paid_by_day[pd.date().isoformat()] += 1

    trends = [
        {
            "date": d.isoformat(),
            "label": d.strftime("%b %d"),
            "signups": signup_by_day[d.isoformat()],
            "active": active_by_day[d.isoformat()],
            "paid": paid_by_day[d.isoformat()],
        }
        for d in trend_days
    ]

    # System canaries
    open_tickets = int(db.query(func.count(SupportTicket.id)).filter(SupportTicket.status == "open").scalar() or 0)
    dpdp_open = int(
        db.query(func.count(SupportTicket.id))
        .filter(SupportTicket.ticket_type == "dpdp_grievance", SupportTicket.status != "resolved")
        .scalar()
        or 0
    )
    ai_errors_24h = int(
        db.query(func.count(AIUsageLog.id))
        .filter(AIUsageLog.status != "ok", AIUsageLog.created_at >= d1)
        .scalar()
        or 0
    )
    canaries = [
        {"id": "db", "label": "PostgreSQL", "status": "ok", "detail": "Connected"},
        {
            "id": "llm",
            "label": "Arthur AI LLM",
            "status": "ok" if (settings.GROQ_API_KEY or settings.GEMINI_API_KEY) else "warn",
            "detail": "Groq/Gemini configured" if (settings.GROQ_API_KEY or settings.GEMINI_API_KEY) else "No API key set",
        },
        {
            "id": "ai_errors",
            "label": "AI Errors (24h)",
            "status": "warn" if ai_errors_24h > 0 else "ok",
            "detail": f"{ai_errors_24h} failed calls",
        },
        {
            "id": "dpdp",
            "label": "DPDP SLA Queue",
            "status": "warn" if dpdp_open > 0 else "ok",
            "detail": f"{dpdp_open} open DPDP" if dpdp_open > 0 else "Clear",
        },
        {
            "id": "support",
            "label": "Support Queue",
            "status": "ok" if open_tickets < 10 else "warn",
            "detail": f"{open_tickets} open",
        },
    ]

    return {
        "generated_at": now.isoformat(),
        "kpis": {
            "mrr_inr": rev.get("mrr_estimate_inr", 0),
            "arr_inr": rev.get("arr_estimate_inr", 0),
            "revenue_this_month_inr": rev_month,
            "net_revenue_month_inr": net_revenue_month,
            "burn_month_inr": total_burn_month,
            "gross_margin_pct": gross_margin_pct,
            "founder_seats_claimed": founder_claimed,
            "founder_seat_cap": founder_cap,
            "total_users": total_users,
            "paid_users": overview["users"].get("premium", 0),
            "dau": dau,
            "wau": wau,
            "mau": mau,
        },
        "trends_30d": trends,
        "activation_funnel": funnel,
        "canaries": canaries,
        "burn_breakdown": {
            "manual_infra_inr": round(manual_burn_month, 2),
            "ai_spend_inr": round(ai_cost_month, 2),
            "razorpay_fees_inr": round(rzp_fees_month, 2),
            "fee_rate_pct": PAYU_FEE_RATE * 100,
        },
    }


@router.get("/users/{target_user_id}/activity")
def get_user_activity(
    target_user_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Aggregate activity counts ONLY — never raw transaction descriptions or balances."""
    profile = db.query(Profile).filter(Profile.user_id == target_user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User not found")

    sub = db.query(UserSubscription).filter(UserSubscription.user_id == target_user_id).first()
    ent = db.query(UserEntitlement).filter(UserEntitlement.user_id == target_user_id).first()

    accounts_count = int(db.query(func.count(Account.id)).filter(Account.user_id == target_user_id).scalar() or 0)
    txns_count = int(db.query(func.count(Transaction.id)).filter(Transaction.user_id == target_user_id).scalar() or 0)
    budgets_count = int(db.query(func.count(Budget.id)).filter(Budget.user_id == target_user_id).scalar() or 0)
    goals_count = int(db.query(func.count(Goal.id)).filter(Goal.user_id == target_user_id).scalar() or 0)
    ai_calls = int(db.query(func.count(AIUsageLog.id)).filter(AIUsageLog.user_id == target_user_id).scalar() or 0)
    ai_tokens = int(
        db.query(func.coalesce(func.sum(AIUsageLog.total_tokens), 0))
        .filter(AIUsageLog.user_id == target_user_id)
        .scalar()
        or 0
    )

    month_key = datetime.now(timezone.utc).strftime("%Y-%m")
    quota_row = (
        db.query(UsageCounter)
        .filter(
            UsageCounter.user_id == target_user_id,
            UsageCounter.metric == "arthur_messages_per_month",
            UsageCounter.period_key == month_key,
        )
        .first()
    )

    beta_flags: dict[str, Any] = {}
    if profile.beta_flags:
        try:
            beta_flags = json.loads(profile.beta_flags)
        except (ValueError, TypeError):
            beta_flags = {}

    return {
        "user_id": profile.user_id,
        "name": profile.name,
        "email": profile.email,
        "status": profile.status or "active",
        "plan_id": normalize_plan_id(
            ent.plan_code if ent else None,
            billing_cycle=sub.billing_cycle if sub else None,
            tier=profile.plan_tier,
        ),
        "plan_label": normalize_plan_label(
            ent.plan_code if ent else None,
            billing_cycle=sub.billing_cycle if sub else None,
            tier=profile.plan_tier,
        ),
        "founder_member": bool(profile.founder_member),
        "onboarding_completed": bool(profile.onboarding_completed),
        "created_at": profile.created_at.isoformat() if profile.created_at else None,
        "last_active_at": (profile.last_active_at or profile.updated_at).isoformat()
        if (profile.last_active_at or profile.updated_at)
        else None,
        "counts": {
            "accounts": accounts_count,
            "transactions": txns_count,
            "budgets": budgets_count,
            "goals": goals_count,
            "ai_calls": ai_calls,
            "ai_tokens": ai_tokens,
            "arthur_quota_used_month": int(quota_row.used_count) if quota_row else 0,
        },
        "beta_flags": beta_flags,
    }


@router.patch("/users/{target_user_id}/flags")
def update_user_beta_flags(
    target_user_id: str,
    payload: UserFlagsRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == target_user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User not found")

    prev = {}
    if profile.beta_flags:
        try:
            prev = json.loads(profile.beta_flags)
        except (ValueError, TypeError):
            prev = {}

    profile.beta_flags = json.dumps(payload.beta_flags)
    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_BETA_FLAGS_UPDATE",
        target_type="user",
        target_id=target_user_id,
        diff_note={"from": prev, "to": payload.beta_flags, "note": payload.note or ""},
    )
    db.commit()
    return {"status": "ok", "user_id": target_user_id, "beta_flags": payload.beta_flags}


@router.post("/users/{target_user_id}/reset-ai-quota")
def reset_user_ai_quota(
    target_user_id: str,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == target_user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User not found")

    month_key = datetime.now(timezone.utc).strftime("%Y-%m")
    quota_row = (
        db.query(UsageCounter)
        .filter(
            UsageCounter.user_id == target_user_id,
            UsageCounter.metric == "arthur_messages_per_month",
            UsageCounter.period_key == month_key,
        )
        .first()
    )
    prev_used = int(quota_row.used_count) if quota_row else 0
    if quota_row:
        quota_row.used_count = 0

    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_RESET_AI_QUOTA",
        target_type="user",
        target_id=target_user_id,
        diff_note={"month_key": month_key, "previous_used": prev_used},
    )
    db.commit()
    return {"status": "ok", "user_id": target_user_id, "month_key": month_key, "previous_used": prev_used}


@router.patch("/users/{target_user_id}/status")
def update_user_status(
    target_user_id: str,
    payload: UserStatusRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    new_status = (payload.status or "").strip().lower()
    if new_status not in ("active", "suspended"):
        raise HTTPException(status_code=400, detail="Status must be 'active' or 'suspended'")
    profile = db.query(Profile).filter(Profile.user_id == target_user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User not found")

    prev_status = profile.status
    profile.status = new_status
    record_admin_audit(
        db,
        admin_user=current_user,
        action="USER_STATUS_UPDATE",
        target_type="user",
        target_id=target_user_id,
        diff_note={"from": prev_status, "to": new_status, "note": payload.note or ""},
    )
    db.commit()
    return {"status": "ok", "user_id": target_user_id, "account_status": new_status}
