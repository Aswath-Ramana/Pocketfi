"""Idempotent daily reminder & weekly wealth digest email jobs using email_outbox."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.finance import Asset, Liability, RecurringEntry
from app.models.user import Profile, UserNotificationPreference
from app.services.email import EmailDeliveryError, enqueue_email, smtp_configured

logger = logging.getLogger("pocketfi.reminders")


def make_dedupe_key(user_id: str, reminder_type: str, date_str: str) -> str:
    """Deterministic idempotency key: <user_id>:<type>:<YYYY-MM-DD>."""
    return f"{user_id}:{reminder_type}:{date_str}"


def run_daily_reminders(db: Session) -> dict[str, int]:
    """Enqueue due-bill email reminders for opted-in users (deduped per day)."""
    if not smtp_configured():
        return {"enqueued": 0, "skipped_no_smtp": 1}

    now = datetime.now(timezone.utc)
    today_str = now.date().isoformat()
    enqueued = 0

    prefs = (
        db.query(UserNotificationPreference)
        .filter(
            UserNotificationPreference.email_reminders == True,  # noqa: E712
            UserNotificationPreference.remind_bills_due == True,  # noqa: E712
        )
        .all()
    )
    if not prefs:
        return {"enqueued": 0}

    user_ids = [p.user_id for p in prefs]
    profiles = {p.user_id: p for p in db.query(Profile).filter(Profile.user_id.in_(user_ids)).all()}

    for pref in prefs:
        prof = profiles.get(pref.user_id)
        if not prof or not prof.email:
            continue

        # Look for active recurring entries with upcoming day_of_month in next 3 days
        target_days = {(now + timedelta(days=offset)).day for offset in (1, 3)}
        due_entries = (
            db.query(RecurringEntry)
            .filter(
                RecurringEntry.user_id == pref.user_id,
                RecurringEntry.is_active == True,  # noqa: E712
            )
            .all()
        )
        upcoming = [e for e in due_entries if getattr(e, "day_of_month", None) in target_days]
        if not upcoming:
            continue

        key = make_dedupe_key(pref.user_id, "bills_due", today_str)
        lines = [f"- {getattr(e, 'title', 'Recurring bill')} (due day {getattr(e, 'day_of_month', '?')})" for e in upcoming[:5]]
        body = (
            f"Hi {prof.name},\n\n"
            f"You have {len(upcoming)} upcoming bill/EMI reminder(s):\n"
            + "\n".join(lines)
            + "\n\nOpen PocketFi to review your cashflow.\n— PocketFi"
        )
        try:
            enqueue_email(
                db,
                to_email=prof.email,
                subject=f"PocketFi — {len(upcoming)} upcoming bill reminder(s)",
                body_text=body,
                idempotency_key=key,
            )
            enqueued += 1
        except EmailDeliveryError as exc:
            logger.debug("Reminder email skipped for %s: %s", pref.user_id, exc)

    db.commit()
    return {"enqueued": enqueued}


def run_weekly_wealth_digest(db: Session) -> dict[str, int]:
    """Enqueue weekly Net Worth digest emails for opted-in users (deduped per date)."""
    if not smtp_configured():
        return {"enqueued": 0, "skipped_no_smtp": 1}

    now = datetime.now(timezone.utc)
    today_str = now.date().isoformat()
    enqueued = 0

    prefs = (
        db.query(UserNotificationPreference)
        .filter(UserNotificationPreference.email_weekly_summary == True)  # noqa: E712
        .all()
    )
    if not prefs:
        return {"enqueued": 0}

    user_ids = [p.user_id for p in prefs]
    profiles = {p.user_id: p for p in db.query(Profile).filter(Profile.user_id.in_(user_ids)).all()}

    for pref in prefs:
        prof = profiles.get(pref.user_id)
        if not prof or not prof.email:
            continue

        total_assets = float(
            db.query(func.coalesce(func.sum(Asset.current_value), 0))
            .filter(Asset.user_id == pref.user_id)
            .scalar()
            or 0
        )
        total_liab = float(
            db.query(func.coalesce(func.sum(Liability.outstanding_amount), 0))
            .filter(Liability.user_id == pref.user_id)
            .scalar()
            or 0
        )
        net_worth = total_assets - total_liab
        key = make_dedupe_key(pref.user_id, "weekly_digest", today_str)
        body = (
            f"Hi {prof.name},\n\n"
            f"Here is your weekly PocketFi wealth snapshot:\n"
            f"- Total Assets: ₹{total_assets:,.0f}\n"
            f"- Total Liabilities: ₹{total_liab:,.0f}\n"
            f"- Net Worth: ₹{net_worth:,.0f}\n\n"
            f"— PocketFi"
        )
        try:
            enqueue_email(
                db,
                to_email=prof.email,
                subject="PocketFi — Your weekly wealth snapshot",
                body_text=body,
                idempotency_key=key,
            )
            enqueued += 1
        except EmailDeliveryError as exc:
            logger.debug("Weekly digest skipped for %s: %s", pref.user_id, exc)

    db.commit()
    return {"enqueued": enqueued}
