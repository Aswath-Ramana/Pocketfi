"""Admin RBAC dependency, plan normalization, and immutable audit logging."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user
from app.models.admin_ops import AdminAuditLog


def check_admin(user: dict) -> None:
    email = (user.get("email") or "").lower().strip()
    is_admin = bool(user.get("is_admin", False)) or (email in settings.admin_emails_set)
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin privileges required")


def require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    """FastAPI dependency enforcing admin-only RBAC on every /api/v1/admin/* route."""
    check_admin(current_user)
    return current_user


def normalize_plan_id(plan_id: str | None, billing_cycle: str | None = None, tier: str | None = None) -> str:
    """Normalize legacy wealth_* / free / pro_* identifiers to canonical plan IDs."""
    raw = (plan_id or "").strip().lower()
    cycle = (billing_cycle or "").strip().lower()
    t = (tier or "").strip().lower()

    if raw in ("pro_lifetime", "founder_lifetime") or cycle == "lifetime":
        return "pro_lifetime"
    if raw in ("pro_annual", "wealth_annual", "founder_annual") or (t in ("pro", "wealth") and cycle == "annual"):
        return "pro_annual"
    if raw in ("pro_monthly", "wealth_monthly") or (t in ("pro", "wealth") and cycle == "monthly"):
        return "pro_monthly"
    if raw == "free" or (not raw and t in ("", "free")):
        return "free"
    if t in ("pro", "wealth"):
        return "pro_annual" if cycle == "annual" else "pro_monthly"
    return "free"


def normalize_plan_label(plan_id: str | None, billing_cycle: str | None = None, tier: str | None = None) -> str:
    """Canonical human-readable plan labels across the Admin Console."""
    canonical = normalize_plan_id(plan_id, billing_cycle=billing_cycle, tier=tier)
    return {
        "free": "Free",
        "pro_monthly": "Pro Monthly",
        "pro_annual": "Pro Annual",
        "pro_lifetime": "Pro Lifetime",
    }.get(canonical, "Free")


def record_admin_audit(
    db: Session,
    *,
    admin_user: dict,
    action: str,
    target_type: str,
    target_id: str | None = None,
    diff_note: Any = None,
) -> AdminAuditLog:
    """Append an immutable row to admin_audit_logs."""
    if isinstance(diff_note, (dict, list)):
        note_str = json.dumps(diff_note, default=str)
    elif diff_note is not None:
        note_str = str(diff_note)
    else:
        note_str = None

    row = AdminAuditLog(
        admin_id=str(admin_user.get("user_id") or "unknown"),
        admin_email=admin_user.get("email"),
        action=action,
        target_type=target_type,
        target_id=str(target_id) if target_id is not None else None,
        diff_note=note_str,
    )
    db.add(row)
    return row


def add_business_days(start: datetime, days: int) -> datetime:
    """Return a timezone-aware UTC datetime `days` business days after `start`."""
    current = start if start.tzinfo else start.replace(tzinfo=timezone.utc)
    added = 0
    while added < days:
        current = current + timedelta(days=1)
        if current.weekday() < 5:  # Mon-Fri
            added += 1
    return current
