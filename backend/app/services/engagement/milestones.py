import json
from datetime import date, timedelta
from typing import Any, Dict, List, Optional
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.engagement import XPLedgerEntry
from app.models.finance import Account, Budget, Transaction
from app.models.user import Profile
from app.services.onboarding_service import parse_onboarding_state
from app.services.engagement.constants import (
    CREDITS_TARGET,
    MAX_DAILY_XP_CAP,
    MILESTONE_CREDITS_BONUS,
    PROFILE_TASK_DEFS,
    XP_MILESTONE,
)
from app.services.engagement.state import (
    _calculate_level,
    _engagement_progress_payload,
    get_or_create_engagement_state,
)


def award_xp(
    db: Session,
    user_id: str,
    activity_type: str,
    xp_amount: int,
    idempotency_key: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Award non-monetary XP with idempotency and daily earning caps."""
    if idempotency_key:
        existing = (
            db.query(XPLedgerEntry)
            .filter(XPLedgerEntry.idempotency_key == idempotency_key)
            .first()
        )
        if existing:
            state = get_or_create_engagement_state(db, user_id)
            lvl, title, base, next_target = _calculate_level(state.total_xp)
            return {
                "awarded": 0,
                "already_claimed": True,
                "total_xp": state.total_xp,
                "level": state.level,
                "level_title": state.level_title,
                "next_level_xp": next_target,
            }

    today = date.today()
    today_earned = (
        db.query(func.coalesce(func.sum(XPLedgerEntry.xp_amount), 0))
        .filter(
            XPLedgerEntry.user_id == user_id,
            func.date(XPLedgerEntry.created_at) == today,
        )
        .scalar()
        or 0
    )

    remaining_cap = max(0, MAX_DAILY_XP_CAP - int(today_earned))
    effective_xp = min(xp_amount, remaining_cap)
    daily_cap_now_reached = (remaining_cap - effective_xp) <= 0

    state = get_or_create_engagement_state(db, user_id)

    if effective_xp > 0:
        entry = XPLedgerEntry(
            user_id=user_id,
            activity_type=activity_type,
            xp_amount=effective_xp,
            idempotency_key=idempotency_key,
            metadata_json=json.dumps(metadata or {}, default=str),
        )
        db.add(entry)
        state.total_xp += effective_xp

        lvl, title, base, next_target = _calculate_level(state.total_xp)
        state.level = lvl
        state.level_title = title
        db.commit()
        db.refresh(state)
    else:
        lvl, title, base, next_target = _calculate_level(state.total_xp)

    milestone = maybe_award_xp_milestone_credits(db, user_id) if effective_xp > 0 else {"milestone_awarded": False}

    return {
        "awarded": effective_xp,
        "already_claimed": False,
        "daily_cap_reached": daily_cap_now_reached,
        "total_xp": state.total_xp,
        "level": state.level,
        "level_title": state.level_title,
        "next_level_xp": next_target,
        "milestone_awarded": milestone.get("milestone_awarded", False),
        "credit_points": milestone.get("credit_points", state.credit_points),
    }


def award_credits(
    db: Session,
    user_id: str,
    amount: int,
    *,
    idempotency_key: str,
    activity_type: str = "profile_task",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Award credit points toward 100-credit cycles; auto-complete cycle at target."""
    if amount <= 0:
        state = get_or_create_engagement_state(db, user_id)
        return {"credits_awarded": 0, "cycle_completed": False, **_engagement_progress_payload(state)}

    existing = (
        db.query(XPLedgerEntry)
        .filter(XPLedgerEntry.idempotency_key == idempotency_key)
        .first()
    )
    state = get_or_create_engagement_state(db, user_id)
    if existing:
        return {"credits_awarded": 0, "already_claimed": True, "cycle_completed": False, **_engagement_progress_payload(state)}

    state.credit_points = min(CREDITS_TARGET, int(state.credit_points or 0) + amount)
    state.total_credits_earned = int(state.total_credits_earned or 0) + amount
    cycle_completed = False
    bonus_xp = 0

    if state.credit_points >= CREDITS_TARGET:
        state.credit_points = 0
        state.credits_cycles_completed = int(state.credits_cycles_completed or 0) + 1
        cycle_completed = True
        bonus_xp = 50
        award_xp(
            db=db,
            user_id=user_id,
            activity_type="credits_cycle_bonus",
            xp_amount=bonus_xp,
            idempotency_key=f"{idempotency_key}:cycle_bonus",
            metadata={"cycle": state.credits_cycles_completed},
        )

    entry = XPLedgerEntry(
        user_id=user_id,
        activity_type=activity_type,
        xp_amount=0,
        idempotency_key=idempotency_key,
        metadata_json=json.dumps({"credits": amount, **(metadata or {})}, default=str),
    )
    db.add(entry)
    db.commit()
    db.refresh(state)

    payload = _engagement_progress_payload(state)
    payload.update({"credits_awarded": amount, "cycle_completed": cycle_completed, "cycle_bonus_xp": bonus_xp})
    return payload


def maybe_award_xp_milestone_credits(db: Session, user_id: str) -> Dict[str, Any]:
    """One-time 100 credit bonus when user crosses 1000 total XP."""
    state = get_or_create_engagement_state(db, user_id)
    if state.total_xp < XP_MILESTONE or state.milestone_1000_xp_claimed:
        return {"milestone_awarded": False, **_engagement_progress_payload(state)}

    state.milestone_1000_xp_claimed = True
    db.commit()
    res = award_credits(
        db=db,
        user_id=user_id,
        amount=MILESTONE_CREDITS_BONUS,
        idempotency_key=f"xp_milestone_{XP_MILESTONE}_{user_id}",
        activity_type="xp_milestone",
        metadata={"milestone_xp": XP_MILESTONE},
    )
    res["milestone_awarded"] = True
    return res


def update_daily_streak(db: Session, user_id: str, activity_date: Optional[date] = None) -> Dict[str, Any]:
    """
    Advance or protect daily active streak.
    Pauses rather than wipes progress on missed days; utilizes streak saves when available.
    """
    today = activity_date or date.today()
    state = get_or_create_engagement_state(db, user_id)

    last_date = state.last_activity_date
    streak_saved = False
    streak_bonus_xp = 0

    if last_date is None:
        state.current_streak = 1
        state.longest_streak = 1
        state.streak_paused = False
    elif last_date == today:
        pass
    elif last_date == today - timedelta(days=1):
        state.current_streak += 1
        state.streak_paused = False
        if state.current_streak > state.longest_streak:
            state.longest_streak = state.current_streak

        if state.current_streak % 7 == 0:
            streak_bonus_xp = 35
            award_xp(
                db=db,
                user_id=user_id,
                activity_type="streak_bonus",
                xp_amount=streak_bonus_xp,
                idempotency_key=f"streak_7d_{user_id}_{today}_{state.current_streak}",
                metadata={"streak": state.current_streak},
            )
            state.streak_saves_available = min(5, state.streak_saves_available + 1)
    else:
        days_missed = (today - last_date).days
        if days_missed == 2 and state.streak_saves_available > 0:
            state.streak_saves_available -= 1
            state.current_streak += 1
            state.streak_paused = False
            streak_saved = True
        else:
            state.current_streak = 1
            state.streak_paused = True

    state.last_activity_date = today
    db.commit()
    db.refresh(state)

    return {
        "current_streak": state.current_streak,
        "longest_streak": state.longest_streak,
        "streak_saves_available": state.streak_saves_available,
        "streak_saved": streak_saved,
        "streak_bonus_xp": streak_bonus_xp,
        "streak_paused": state.streak_paused,
    }


def _task_claimed(db: Session, user_id: str, task_id: str) -> bool:
    key = f"profile_task_{task_id}_{user_id}"
    return (
        db.query(XPLedgerEntry)
        .filter(XPLedgerEntry.idempotency_key == key)
        .first()
        is not None
    )


def _evaluate_profile_task(db: Session, user_id: str, task_id: str) -> bool:
    today = date.today()
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if task_id == "complete_profile":
        if profile and profile.onboarding_completed:
            return True
        if profile and profile.onboarding_state:
            state = parse_onboarding_state(profile.onboarding_state)
            return bool(state.get("steps_completed", {}).get("profile"))
        return False
    if task_id == "add_first_account":
        return db.query(Account).filter(Account.user_id == user_id).count() > 0
    if task_id == "log_first_transaction":
        return db.query(Transaction).filter(Transaction.user_id == user_id).count() > 0
    if task_id == "log_transaction_today":
        return (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_date == today,
            )
            .count()
            > 0
        )
    if task_id == "set_budget":
        return db.query(Budget).filter(Budget.user_id == user_id).count() > 0
    if task_id == "create_goal":
        from app.models.finance import Goal

        return db.query(Goal).filter(Goal.user_id == user_id).count() > 0
    return False


def get_profile_tasks(db: Session, user_id: str) -> List[Dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for task in PROFILE_TASK_DEFS:
        completed = _evaluate_profile_task(db, user_id, task["id"])
        claimed = _task_claimed(db, user_id, task["id"])
        items.append(
            {
                **task,
                "completed": completed,
                "claimed": claimed,
                "claimable": completed and not claimed,
            }
        )
    return items


def claim_profile_task(db: Session, user_id: str, task_id: str) -> Dict[str, Any]:
    task = next((t for t in PROFILE_TASK_DEFS if t["id"] == task_id), None)
    if not task:
        return {"status": "error", "message": "Unknown task"}

    if not _evaluate_profile_task(db, user_id, task_id):
        return {"status": "error", "message": "Task requirements not met yet"}

    idempotency_key = f"profile_task_{task_id}_{user_id}"
    if _task_claimed(db, user_id, task_id):
        state = get_or_create_engagement_state(db, user_id)
        return {"status": "already_claimed", **_engagement_progress_payload(state)}

    xp_res = award_xp(
        db=db,
        user_id=user_id,
        activity_type="profile_task",
        xp_amount=int(task["xp_reward"]),
        idempotency_key=idempotency_key,
        metadata={"task_id": task_id},
    )
    credit_res = award_credits(
        db=db,
        user_id=user_id,
        amount=int(task["credit_reward"]),
        idempotency_key=f"{idempotency_key}:credits",
        activity_type="profile_task_credits",
        metadata={"task_id": task_id},
    )
    return {
        "status": "claimed",
        "task_id": task_id,
        "xp": xp_res,
        "credits": credit_res,
    }
