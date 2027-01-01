import json
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, Optional
from sqlalchemy.orm import Session

from app.data.trivia_questions import pick_daily_trivia
from app.models.engagement import DailyQuest, XPLedgerEntry
from app.models.finance import NetWorthSnapshot
from app.services.engagement.constants import (
    DAILY_FINANCIAL_ADVICE,
    PLAN_CATALOG,
    PULSE_FLAT_RUPEES,
)
from app.services.engagement.milestones import (
    award_credits,
    award_xp,
    maybe_award_xp_milestone_credits,
    update_daily_streak,
)
from app.services.engagement.state import (
    _calculate_level,
    _engagement_progress_payload,
    get_or_create_engagement_state,
)


def get_daily_quest(db: Session, user_id: str, quest_date: Optional[date] = None) -> DailyQuest:
    """Retrieve today's action card or dynamically generate a contextual 30–90 second task."""
    today = quest_date or date.today()
    quest = (
        db.query(DailyQuest)
        .filter(DailyQuest.user_id == user_id, DailyQuest.quest_date == today)
        .first()
    )
    if quest:
        return quest

    day_of_week = today.weekday()
    quest_templates = [
        ("review_transactions", "Review Yesterday's Ledger", "Verify your recent transactions and ensure categories are clean.", "/ledger", 25),
        ("check_budget", "Check Monthly Budget Caps", "See how your spending compares to your monthly 50/30/20 budget allocations.", "/app/budget", 20),
        ("verify_accounts", "Reconcile Account Balances", "Run a quick check on your bank and wallet balances.", "/app/assets", 20),
        ("learn_bite", "Complete a 60s Money Lesson", "Read today's practical finance guide and test your knowledge.", "/app/overview", 30),
        ("review_goals", "Inspect Your Financial Goals", "Review your emergency fund and retirement SIP milestones.", "/app/goals", 20),
        ("daily_checkin", "Daily Financial Pulse Check", "Take 30 seconds to review your net worth and upcoming bills.", "/app/overview", 20),
        ("money_date", "Weekly Money Date", "Review your weekly financial recap and celebrate your progress.", "/app/overview", 35),
    ]

    q_type, title, desc, route, xp = quest_templates[day_of_week % len(quest_templates)]

    quest = DailyQuest(
        user_id=user_id,
        quest_date=today,
        quest_type=q_type,
        title=title,
        description=desc,
        action_route=route,
        xp_reward=xp,
        completed=False,
    )
    db.add(quest)
    db.commit()
    db.refresh(quest)
    return quest


def complete_daily_quest(db: Session, user_id: str, quest_id: str) -> Dict[str, Any]:
    """Complete quest, award XP idempotently, and progress streak."""
    try:
        q_uuid = uuid.UUID(str(quest_id))
    except (ValueError, TypeError):
        return {"status": "error", "message": "Invalid quest ID"}

    quest = db.query(DailyQuest).filter(DailyQuest.id == q_uuid, DailyQuest.user_id == user_id).first()
    if not quest:
        return {"status": "error", "message": "Quest not found"}

    if quest.completed:
        state = get_or_create_engagement_state(db, user_id)
        return {
            "status": "already_completed",
            "quest_id": str(quest.id),
            "xp_rewarded": 0,
            "total_xp": state.total_xp,
            "current_streak": state.current_streak,
        }

    quest.completed = True
    quest.completed_at = datetime.now(timezone.utc)

    xp_res = award_xp(
        db=db,
        user_id=user_id,
        activity_type="daily_quest",
        xp_amount=int(quest.xp_reward or 20),
        idempotency_key=f"quest_{quest.id}",
        metadata={"quest_type": quest.quest_type, "quest_title": quest.title},
    )

    streak_res = update_daily_streak(db, user_id)
    db.commit()

    return {
        "status": "completed",
        "quest_id": str(quest.id),
        "title": quest.title,
        "xp_rewarded": xp_res["awarded"],
        "total_xp": xp_res["total_xp"],
        "level": xp_res["level"],
        "level_title": xp_res["level_title"],
        "streak": streak_res,
    }


def _daily_advice_index(user_id: str, day: date) -> int:
    seed = f"advice:{user_id}:{day.isoformat()}"
    return int(hash(seed) & 0x7FFFFFFF) % len(DAILY_FINANCIAL_ADVICE)


def _daily_trivia_for_user(db: Session, user_id: str, day: date) -> dict[str, Any]:
    state = get_or_create_engagement_state(db, user_id)
    lvl, _, _, _ = _calculate_level(state.total_xp)
    return pick_daily_trivia(user_id, day.isoformat(), lvl)


def pulse_direction(change: float | None) -> str | None:
    if change is None:
        return None
    if abs(change) < PULSE_FLAT_RUPEES:
        return "flat"
    return "up" if change > 0 else "down"


def _pulse_key(user_id: str, day: date) -> str:
    return f"daily_pulse_{user_id}_{day.isoformat()}"


def _pulse_entry(db: Session, user_id: str, day: date) -> XPLedgerEntry | None:
    return (
        db.query(XPLedgerEntry)
        .filter(XPLedgerEntry.idempotency_key == _pulse_key(user_id, day))
        .first()
    )


def _pulse_meta(entry: XPLedgerEntry | None) -> dict[str, Any]:
    if not entry or not entry.metadata_json:
        return {}
    try:
        parsed = json.loads(entry.metadata_json)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def build_portfolio_pulse(db: Session, user_id: str) -> dict[str, Any]:
    """Today's net worth against the previous saved day. Records today's snapshot."""
    from app.services.snapshot_service import record_net_worth_snapshot

    today = date.today()
    previous = (
        db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user_id, NetWorthSnapshot.snapshot_date < today)
        .order_by(NetWorthSnapshot.snapshot_date.desc())
        .first()
    )
    current = record_net_worth_snapshot(db, user_id)
    net = float(current.net_worth or 0) if current else 0.0
    prior = float(previous.net_worth or 0) if previous else None
    change = None if prior is None else round(net - prior, 2)
    entry = _pulse_entry(db, user_id, today)
    meta = _pulse_meta(entry)
    return {
        "net_worth": round(net, 2),
        "total_assets": round(float(current.total_assets or 0), 2) if current else 0.0,
        "total_liabilities": round(float(current.total_liabilities or 0), 2) if current else 0.0,
        "previous_net_worth": None if prior is None else round(prior, 2),
        "previous_date": previous.snapshot_date.isoformat() if previous else None,
        "change": change,
        "direction": pulse_direction(change),
        "can_call": previous is not None,
        "already_called": entry is not None,
        "called_direction": meta.get("called"),
        "correct": meta.get("correct"),
        "xp_awarded": int(entry.xp_amount or 0) if entry else 0,
    }


def submit_portfolio_call(db: Session, user_id: str, called: str) -> dict[str, Any]:
    """Guess whether net worth rose, fell, or held since the last check-in."""
    if called not in {"up", "down", "flat"}:
        return {"status": "error", "message": "Call up, down, or flat."}
    pulse = build_portfolio_pulse(db, user_id)
    if not pulse["can_call"]:
        return {"status": "no_baseline", "portfolio_pulse": pulse}
    if pulse["already_called"]:
        return {"status": "already_called", "portfolio_pulse": pulse}

    correct = called == pulse["direction"]
    today = date.today()
    xp_res = award_xp(
        db=db,
        user_id=user_id,
        activity_type="daily_pulse",
        xp_amount=20 if correct else 8,
        idempotency_key=_pulse_key(user_id, today),
        metadata={
            "called": called,
            "correct": correct,
            "direction": pulse["direction"],
            "change": pulse["change"],
        },
    )
    credit_res = award_credits(
        db=db,
        user_id=user_id,
        amount=3 if correct else 1,
        idempotency_key=f"daily_pulse_credits_{user_id}_{today.isoformat()}",
        activity_type="daily_pulse_credits",
        metadata={"correct": correct},
    )
    revealed = build_portfolio_pulse(db, user_id)
    return {
        "status": "called",
        "correct": correct,
        "xp": xp_res,
        "credits": credit_res,
        "portfolio_pulse": revealed,
    }


def process_daily_checkin(db: Session, user_id: str) -> Dict[str, Any]:
    """Record daily login, advance streak, and return trivia + advice for today."""
    today = date.today()
    streak = update_daily_streak(db, user_id)
    trivia = _daily_trivia_for_user(db, user_id, today)
    advice_idx = _daily_advice_index(user_id, today)
    idempotency_key = f"daily_trivia_{user_id}_{today.isoformat()}"
    already_answered = (
        db.query(XPLedgerEntry)
        .filter(XPLedgerEntry.idempotency_key == idempotency_key)
        .first()
        is not None
    )

    from app.core.entitlements import earned_access_snapshot

    state = get_or_create_engagement_state(db, user_id)
    maybe_award_xp_milestone_credits(db, user_id)
    db.refresh(state)
    progress = _engagement_progress_payload(state)
    quest = get_daily_quest(db, user_id, today)

    return {
        "date": today.isoformat(),
        "streak": streak,
        "engagement": progress,
        "earned_access": earned_access_snapshot(db, user_id),
        "portfolio_pulse": build_portfolio_pulse(db, user_id),
        "daily_advice": {
            "text": DAILY_FINANCIAL_ADVICE[advice_idx],
            "category": "daily_tip",
        },
        "daily_trivia": {
            "question_id": f"trivia_{today.isoformat()}_{trivia.get('difficulty')}_{trivia.get('pool_index', 0)}",
            "question": trivia["question"],
            "options": trivia["options"],
            "difficulty": trivia.get("difficulty", "beginner"),
            "already_answered": already_answered,
        },
        "daily_quest": {
            "id": str(quest.id),
            "title": quest.title,
            "description": quest.description,
            "xp_reward": quest.xp_reward,
            "action_route": quest.action_route,
            "completed": quest.completed,
        },
        "plans": PLAN_CATALOG,
    }


def submit_daily_trivia(
    db: Session,
    user_id: str,
    *,
    selected_index: int,
) -> Dict[str, Any]:
    today = date.today()
    trivia = _daily_trivia_for_user(db, user_id, today)
    correct = int(selected_index) == int(trivia["correct_index"])
    xp_amount = 20 if correct else 8
    xp_res = award_xp(
        db=db,
        user_id=user_id,
        activity_type="daily_trivia",
        xp_amount=xp_amount,
        idempotency_key=f"daily_trivia_{user_id}_{today.isoformat()}",
        metadata={
            "correct": correct,
            "difficulty": trivia.get("difficulty"),
            "question_id": f"trivia_{today.isoformat()}",
        },
    )
    credit_res = award_credits(
        db=db,
        user_id=user_id,
        amount=5 if correct else 2,
        idempotency_key=f"daily_trivia_credits_{user_id}_{today.isoformat()}",
        activity_type="daily_trivia_credits",
        metadata={"correct": correct},
    )
    streak = update_daily_streak(db, user_id)
    return {
        "correct": correct,
        "correct_index": trivia["correct_index"],
        "explanation": trivia["explanation"],
        "difficulty": trivia.get("difficulty"),
        "xp": xp_res,
        "credits": credit_res,
        "streak": streak,
    }
