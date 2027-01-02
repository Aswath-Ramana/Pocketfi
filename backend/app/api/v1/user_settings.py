from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import Profile, UserNotificationPreference
from app.schemas.notification_preferences import NotificationPreferencesPayload
from app.services.notification_preferences_service import (
    get_profile_notification_preferences,
    save_profile_notification_preferences,
)

router = APIRouter(prefix="/settings", tags=["User Settings"])

NOTIFICATION_PREF_FIELDS = (
    "remind_bills_due",
    "remind_budget_alerts",
    "remind_deposit_maturity",
    "email_reminders",
    "email_weekly_summary",
    "email_product_updates",
)


class NotificationPrefsPatch(BaseModel):
    remind_bills_due: bool | None = None
    remind_budget_alerts: bool | None = None
    remind_deposit_maturity: bool | None = None
    email_reminders: bool | None = None
    email_weekly_summary: bool | None = None
    email_product_updates: bool | None = None


def _serialize_notif_prefs(row: UserNotificationPreference | None) -> dict:
    if not row:
        return {
            "remind_bills_due": True,
            "remind_budget_alerts": True,
            "remind_deposit_maturity": True,
            "email_reminders": True,
            "email_weekly_summary": False,
            "email_product_updates": True,
        }
    return {
        "remind_bills_due": bool(row.remind_bills_due),
        "remind_budget_alerts": bool(row.remind_budget_alerts),
        "remind_deposit_maturity": bool(row.remind_deposit_maturity),
        "email_reminders": bool(row.email_reminders),
        "email_weekly_summary": bool(row.email_weekly_summary),
        "email_product_updates": bool(row.email_product_updates),
    }


@router.get("/notifications")
def get_user_notifications_settings(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = (
        db.query(UserNotificationPreference)
        .filter(UserNotificationPreference.user_id == current_user["user_id"])
        .first()
    )
    return _serialize_notif_prefs(row)


@router.patch("/notifications")
def patch_user_notifications_settings(
    payload: NotificationPrefsPatch,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    row = db.query(UserNotificationPreference).filter(UserNotificationPreference.user_id == user_id).first()
    if not row:
        row = UserNotificationPreference(user_id=user_id)
        db.add(row)
    for field in NOTIFICATION_PREF_FIELDS:
        val = getattr(payload, field)
        if val is not None:
            setattr(row, field, val)
    db.commit()
    db.refresh(row)
    return _serialize_notif_prefs(row)


@router.get("/notification-preferences", response_model=NotificationPreferencesPayload)
def get_notification_preferences(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        return NotificationPreferencesPayload()
    return get_profile_notification_preferences(profile)


@router.put("/notification-preferences", response_model=NotificationPreferencesPayload)
def update_notification_preferences(
    payload: NotificationPreferencesPayload,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        return payload
    return save_profile_notification_preferences(db, profile, payload)
