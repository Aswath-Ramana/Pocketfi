import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.engagement import WeeklyRecap, XPLedgerEntry
from app.models.finance import Transaction
from app.services.cash_flow_rules import cash_flow_criteria
from app.services.engagement.constants import PLAN_CATALOG
from app.services.engagement.milestones import (
    award_xp,
    get_profile_tasks,
    maybe_award_xp_milestone_credits,
)
from app.services.engagement.quests import (
    _daily_trivia_for_user,
    build_portfolio_pulse,
    get_daily_quest,
)
from app.services.engagement.state import (
    _engagement_progress_payload,
    get_or_create_engagement_state,
)


def get_or_generate_weekly_recap(db: Session, user_id: str) -> WeeklyRecap:
    """Aggregate past 7 days into a clean 'Money Date' weekly recap."""
    today = date.today()
    week_start = today - timedelta(days=7)
    week_end = today

    recap = (
        db.query(WeeklyRecap)
        .filter(
            WeeklyRecap.user_id == user_id,
            WeeklyRecap.week_start_date == week_start,
        )
        .first()
    )
    if recap:
        return recap

    income_total = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0.0))
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("income"),
            Transaction.transaction_date >= week_start,
            Transaction.transaction_date <= week_end,
        )
        .scalar()
        or 0.0
    )

    expense_total = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0.0))
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("expense"),
            Transaction.transaction_date >= week_start,
            Transaction.transaction_date <= week_end,
        )
        .scalar()
        or 0.0
    )

    tx_count = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date >= week_start,
            Transaction.transaction_date <= week_end,
        )
        .count()
    )

    savings = max(0.0, float(income_total) - float(expense_total))
    savings_rate = round((savings / float(income_total) * 100), 1) if float(income_total) > 0 else 0.0

    summary_data = {
        "period": f"{week_start.strftime('%b %d')} - {week_end.strftime('%b %d, %Y')}",
        "income_total": float(income_total),
        "expense_total": float(expense_total),
        "savings_total": savings,
        "savings_rate_pct": savings_rate,
        "transaction_count": tx_count,
        "insights": [
            f"You recorded {tx_count} transactions over the past 7 days.",
            f"Total outflows were ₹{float(expense_total):,.0f} against inflows of ₹{float(income_total):,.0f}.",
            "Completing your weekly Money Date keeps you aligned with your long-term FIRE trajectory.",
        ],
    }

    recap = WeeklyRecap(
        user_id=user_id,
        week_start_date=week_start,
        week_end_date=week_end,
        summary_json=json.dumps(summary_data, default=str),
        is_reviewed=False,
    )
    db.add(recap)
    db.commit()
    db.refresh(recap)
    return recap


def review_weekly_recap(db: Session, user_id: str, recap_id: str) -> Dict[str, Any]:
    """Mark weekly recap reviewed and award Money Date bonus XP."""
    try:
        r_uuid = uuid.UUID(str(recap_id))
    except (ValueError, TypeError):
        return {"status": "error", "message": "Invalid recap ID"}

    recap = db.query(WeeklyRecap).filter(WeeklyRecap.id == r_uuid, WeeklyRecap.user_id == user_id).first()
    if not recap:
        return {"status": "error", "message": "Weekly recap not found"}

    if recap.is_reviewed:
        state = get_or_create_engagement_state(db, user_id)
        return {
            "status": "already_reviewed",
            "recap_id": str(recap.id),
            "xp_awarded": 0,
            "total_xp": state.total_xp,
        }

    recap.is_reviewed = True
    recap.reviewed_at = datetime.now(timezone.utc)

    xp_res = award_xp(
        db=db,
        user_id=user_id,
        activity_type="weekly_recap",
        xp_amount=50,
        idempotency_key=f"recap_{recap.id}",
        metadata={"period": f"{recap.week_start_date} to {recap.week_end_date}"},
    )
    db.commit()

    return {
        "status": "reviewed",
        "recap_id": str(recap.id),
        "xp_awarded": xp_res["awarded"],
        "total_xp": xp_res["total_xp"],
        "level": xp_res["level"],
        "level_title": xp_res["level_title"],
    }


def get_dashboard_engagement(db: Session, user_id: str, user_name: Optional[str] = None) -> Dict[str, Any]:
    state = get_or_create_engagement_state(db, user_id)
    maybe_award_xp_milestone_credits(db, user_id)
    db.refresh(state)
    today = date.today()
    quest = get_daily_quest(db, user_id, today)
    trivia = _daily_trivia_for_user(db, user_id, today)
    trivia_answered = (
        db.query(XPLedgerEntry)
        .filter(XPLedgerEntry.idempotency_key == f"daily_trivia_{user_id}_{today.isoformat()}")
        .first()
        is not None
    )
    hour = datetime.now().hour
    if hour < 12:
        greeting = "Good morning"
    elif hour < 17:
        greeting = "Good afternoon"
    else:
        greeting = "Good evening"

    from app.core.entitlements import earned_access_snapshot

    return {
        "welcome": {
            "greeting": greeting,
            "name": user_name or "there",
            "message": "See today's portfolio move, answer trivia, and finish the mission to earn XP.",
        },
        "engagement": _engagement_progress_payload(state),
        "earned_access": earned_access_snapshot(db, user_id),
        "portfolio_pulse": build_portfolio_pulse(db, user_id),
        "daily_quest": {
            "id": str(quest.id),
            "title": quest.title,
            "description": quest.description,
            "xp_reward": quest.xp_reward,
            "action_route": quest.action_route,
            "completed": quest.completed,
        },
        "daily_trivia": {
            "question": trivia["question"],
            "options": trivia["options"],
            "difficulty": trivia.get("difficulty", "beginner"),
            "already_answered": trivia_answered,
        },
        "profile_tasks": get_profile_tasks(db, user_id),
        "plans": PLAN_CATALOG,
    }
