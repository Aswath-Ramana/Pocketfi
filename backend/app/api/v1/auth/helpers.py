import logging
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.password import hash_password, verify_password, is_legacy_plaintext, needs_rehash
from app.models.user import Profile, OTPVerification, DeletedEmail
from app.services.auth_security_service import rotate_otp_code
from app.services.billing_pricing_service import ensure_login_upgrade_notification, start_wealth_trial


class SignupRequest(BaseModel):
    username: str
    email: str
    password: str
    confirm_password: str
    accept_privacy_policy: bool = False
    accept_data_sharing: bool = False


class LoginRequest(BaseModel):
    email: str
    password: str


class VerifyOTPRequest(BaseModel):
    email: str
    otp_code: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    email: str
    otp_code: str
    password: str
    confirm_password: str


class ResendOTPRequest(BaseModel):
    email: str
    purpose: Literal["signup", "reset", "reactivate"] = "signup"


class PrivacyUpdate(BaseModel):
    store_bank_sms: bool | None = None
    store_full_loan_numbers: bool | None = None
    arthur_ledger_context: bool | None = None
    personalized_insights: bool | None = None


def _post_login_billing_hooks(db: Session, user_id: str, *, is_new_user: bool = False) -> None:
    import app.api.v1.auth as auth_pkg

    log = logging.getLogger("pocketfi.auth")
    if is_new_user:
        try:
            auth_pkg.start_wealth_trial(db, user_id)
        except ValueError as exc:
            log.debug("Wealth trial skipped for user_id=%s: %s", user_id, exc)
    try:
        auth_pkg.ensure_login_upgrade_notification(db, user_id)
    except Exception as exc:
        log.warning("Login upgrade notification hook failed for user_id=%s: %s", user_id, exc)
    try:
        from app.services.ingestion.recategorize_stored import recategorize_stored_transactions

        recategorize_stored_transactions(db, user_id)
    except Exception as exc:
        log.warning("Post-login recategorize hook rolled back for user_id=%s: %s", user_id, exc)
        db.rollback()


def normalize_email(email: str) -> str:
    return email.lower().strip()


def is_admin_email(email: str) -> bool:
    return normalize_email(email) in settings.admin_emails_set


def _send_user_email_or_raise(to_email: str, subject: str, body_text: str) -> None:
    import app.api.v1.auth as auth_pkg

    if not auth_pkg.send_email(to_email=to_email, subject=subject, body_text=body_text):
        raise HTTPException(
            status_code=503,
            detail="Could not send the email. Please try again in a moment.",
        )


def is_email_deleted(db: Session, email: str) -> bool:
    from app.services.privacy_service import email_hash

    normalized = normalize_email(email)
    return (
        db.query(DeletedEmail)
        .filter(DeletedEmail.email.in_([normalized, email_hash(normalized)]))
        .first()
        is not None
    )


def clear_deleted_email(db: Session, email: str) -> None:
    from app.services.privacy_service import email_hash

    normalized = normalize_email(email)
    db.query(DeletedEmail).filter(DeletedEmail.email.in_([normalized, email_hash(normalized)])).delete(
        synchronize_session=False
    )


def _upsert_otp_record(
    db: Session,
    *,
    email: str,
    username: str,
    password_hash: str,
    purpose: str,
) -> tuple[OTPVerification, str]:
    otp_record = db.query(OTPVerification).filter(OTPVerification.email == email).first()
    if not otp_record:
        otp_record = OTPVerification(
            email=email,
            username=username,
            password_hash=password_hash,
            otp_code="000000",
            is_verified=False,
        )
        db.add(otp_record)
        db.flush()
    else:
        otp_record.username = username
        otp_record.password_hash = password_hash
    if purpose == "signup":
        otp_record.privacy_policy_accepted = True
        otp_record.data_sharing_accepted = True
    otp_code = rotate_otp_code(otp_record, purpose=purpose)
    return otp_record, otp_code


def verify_user_password(db: Session, clean_email: str, password: str, profile: Profile) -> bool:
    if profile.password_hash:
        if verify_password(password, profile.password_hash):
            if needs_rehash(profile.password_hash):
                profile.password_hash = hash_password(password)
                db.commit()
            return True
        if is_legacy_plaintext(profile.password_hash, password):
            profile.password_hash = hash_password(password)
            db.commit()
            return True

    otp_record = db.query(OTPVerification).filter(
        OTPVerification.email == clean_email,
        OTPVerification.is_verified == True,
    ).first()
    if otp_record and otp_record.password_hash:
        if verify_password(password, otp_record.password_hash):
            profile.password_hash = otp_record.password_hash
            db.commit()
            return True
        if is_legacy_plaintext(otp_record.password_hash, password):
            hashed = hash_password(password)
            otp_record.password_hash = hashed
            profile.password_hash = hashed
            db.commit()
            return True
    return False
