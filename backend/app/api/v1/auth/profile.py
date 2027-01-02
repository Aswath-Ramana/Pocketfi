from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.password import hash_password, verify_password
from app.core.security import get_current_user
from app.models.user import Profile
from app.schemas.user import OnboardingStateUpdate, ProfileResponse, ProfileUpdate
from app.services.auth_security_service import (
    clear_session_cookie,
    issue_fresh_access_token_for_profile,
    revoke_profile_sessions,
    set_session_cookie,
)
from app.services.erasure_service import erase_user_data
from app.services.onboarding_service import get_onboarding_state, update_onboarding_state
from app.services.privacy_service import dump_preferences, public_policy, read_preferences
from app.api.v1.auth.helpers import (
    PrivacyUpdate,
    is_admin_email,
    is_email_deleted,
    normalize_email,
)

router = APIRouter()


@router.post("/session/refresh")
def refresh_session(
    response: Response,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Issue a new JWT with the current token_version (extends session without bumping tv)."""
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found.")
    token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, token)
    return {"status": "refreshed"}


@router.post("/logout")
def logout_user(
    response: Response,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if profile:
        revoke_profile_sessions(db, profile, reason="logout")
    clear_session_cookie(response)
    return {"status": "logged_out", "message": "Signed out successfully."}


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    confirm_password: str


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User profile not found.")
    if not profile.password_hash:
        raise HTTPException(
            status_code=400,
            detail="Your account uses SSO sign-in and does not have a local password set.",
        )
    if not verify_password(payload.current_password, profile.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if len(payload.new_password or "") < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters.")
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="New passwords do not match.")

    profile.password_hash = hash_password(payload.new_password)
    profile.token_version = int(profile.token_version or 1) + 1
    db.commit()
    db.refresh(profile)

    fresh_token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, fresh_token)
    return {
        "status": "ok",
        "message": "Password updated and other sessions signed out.",
        "access_token": fresh_token,
        "token_version": int(profile.token_version or 1),
    }


@router.post("/logout-all")
def logout_all_devices(
    response: Response,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if profile:
        revoke_profile_sessions(db, profile, reason="logout_all")
    clear_session_cookie(response)
    return {"status": "logged_out_all", "message": "Signed out from all devices."}


@router.get("/privacy")
def read_privacy(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User profile not found.")
    return {"preferences": read_preferences(profile.privacy_preferences), "policy": public_policy()}


@router.patch("/privacy")
def update_privacy(
    payload: PrivacyUpdate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User profile not found.")
    prefs = read_preferences(profile.privacy_preferences)
    for field in ("store_bank_sms", "store_full_loan_numbers", "arthur_ledger_context", "personalized_insights"):
        value = getattr(payload, field)
        if value is not None:
            prefs[field] = value
    if not prefs.get("store_bank_sms"):
        from app.models.finance import Transaction

        db.query(Transaction).filter(Transaction.user_id == profile.user_id, Transaction.raw_sms.isnot(None)).update(
            {Transaction.raw_sms: None},
            synchronize_session=False,
        )
    if not prefs.get("store_full_loan_numbers"):
        from app.models.finance import Liability
        from app.services.privacy_service import mask_loan_account

        for row in db.query(Liability).filter(Liability.user_id == profile.user_id).all():
            row.loan_account_no = mask_loan_account(row.loan_account_no, store_full=False)
    profile.privacy_preferences = dump_preferences(prefs)
    db.commit()
    return {"preferences": read_preferences(profile.privacy_preferences), "policy": public_policy()}


@router.post("/suspend-account")
def suspend_current_user(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if profile:
        profile.status = "suspended"
        revoke_profile_sessions(db, profile, reason="suspend")
        db.commit()
    return {
        "status": "suspended",
        "message": "Your account has been suspended. You will be required to verify via OTP on your next login to reactivate.",
    }


@router.delete("/delete-account")
def delete_current_user_account(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found")

    clean_email = normalize_email(profile.email)
    erase_user_data(db, user_id, clean_email)
    db.commit()

    return {
        "status": "deleted",
        "message": "Your account and all associated financial data have been deleted successfully.",
    }


@router.post("/sync-profile", response_model=ProfileResponse)
def sync_user_profile(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    email = normalize_email(current_user["email"])
    name = current_user["name"]

    if is_email_deleted(db, email):
        raise HTTPException(status_code=403, detail="Account deleted.")

    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        profile = Profile(
            user_id=user_id,
            email=email,
            name=name,
            type="personal",
            currency="INR",
            is_admin=is_admin_email(email),
            status="active",
            monthly_take_home=None,
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    else:
        profile.is_admin = is_admin_email(email)
        db.commit()

    return profile


@router.get("/me", response_model=ProfileResponse)
def get_current_profile(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found. Please sign in again.")
    profile.is_admin = is_admin_email(profile.email)
    db.commit()
    return profile


@router.put("/profile", response_model=ProfileResponse)
def update_user_profile(
    payload: ProfileUpdate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    if payload.name is not None:
        profile.name = payload.name
    if payload.dob is not None:
        profile.dob = payload.dob
    if payload.place is not None:
        profile.place = payload.place
    if payload.occupation is not None:
        profile.occupation = payload.occupation
    if payload.organisation is not None:
        profile.organisation = payload.organisation
    if "monthly_take_home" in payload.model_fields_set:
        profile.monthly_take_home = payload.monthly_take_home
    if payload.planned_retirement_age is not None:
        profile.planned_retirement_age = float(payload.planned_retirement_age)
    if payload.onboarding_completed is not None:
        profile.onboarding_completed = payload.onboarding_completed
        if payload.onboarding_completed and not profile.onboarding_completed_at:
            profile.onboarding_completed_at = datetime.now(timezone.utc)
            update_onboarding_state(
                profile,
                {
                    "current_step": 4,
                    "steps_completed": {
                        "profile": True,
                        "accounts": True,
                        "snapshot": True,
                        "tour": True,
                    },
                },
            )

    profile.is_admin = is_admin_email(profile.email)
    db.commit()
    db.refresh(profile)
    return profile


@router.get("/onboarding-state")
def read_onboarding_state(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return get_onboarding_state(profile)


@router.patch("/onboarding-state")
def patch_onboarding_state(
    payload: OnboardingStateUpdate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(Profile).filter(Profile.user_id == current_user["user_id"]).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found.")

    patch = payload.model_dump(exclude_unset=True)
    state = update_onboarding_state(profile, patch)
    if state["completion_percentage"] >= 100 and not profile.onboarding_completed:
        profile.onboarding_completed = True
        profile.onboarding_completed_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(profile)
    return get_onboarding_state(profile)
