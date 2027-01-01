from typing import Dict, Any
from sqlalchemy.orm import Session

from app.models.engagement import UserEngagementState
from app.services.engagement.constants import (
    CREDITS_TARGET,
    LEVEL_TITLES,
    XP_MILESTONE,
    XP_PER_LEVEL,
)


def _calculate_level(total_xp: int) -> tuple[int, str, int, int]:
    """100 XP per level; level 1 = 0–99 XP, level 2 = 100–199, etc."""
    level = max(1, (total_xp // XP_PER_LEVEL) + 1)
    base_xp = (level - 1) * XP_PER_LEVEL
    next_xp = level * XP_PER_LEVEL
    title_idx = min(level - 1, len(LEVEL_TITLES) - 1)
    return level, LEVEL_TITLES[title_idx], base_xp, next_xp


def get_or_create_engagement_state(db: Session, user_id: str) -> UserEngagementState:
    """Retrieve or initialize engagement profile for user."""
    state = db.query(UserEngagementState).filter(UserEngagementState.user_id == user_id).first()
    if not state:
        state = UserEngagementState(
            user_id=user_id,
            total_xp=0,
            level=1,
            level_title="Money Rookie",
            current_streak=0,
            longest_streak=0,
            last_activity_date=None,
            streak_paused=False,
            streak_saves_available=2,
        )
        db.add(state)
        db.commit()
        db.refresh(state)
    return state


def _engagement_progress_payload(state: UserEngagementState) -> Dict[str, Any]:
    lvl, title, base, next_target = _calculate_level(state.total_xp)
    xp_to_milestone = max(0, XP_MILESTONE - state.total_xp)
    return {
        "total_xp": state.total_xp,
        "level": lvl,
        "level_title": title,
        "level_base_xp": base,
        "next_level_xp": next_target,
        "xp_per_level": XP_PER_LEVEL,
        "current_streak": state.current_streak,
        "longest_streak": state.longest_streak,
        "streak_paused": state.streak_paused,
        "streak_saves_available": state.streak_saves_available,
        "credit_points": state.credit_points,
        "credits_target": CREDITS_TARGET,
        "total_credits_earned": state.total_credits_earned,
        "credits_cycles_completed": state.credits_cycles_completed,
        "xp_milestone": XP_MILESTONE,
        "xp_to_milestone": xp_to_milestone,
        "milestone_1000_xp_claimed": state.milestone_1000_xp_claimed,
    }
