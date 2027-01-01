import secrets
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.password import hash_password
from app.models.user import Profile, OTPVerification
from app.services.auth_security_service import (
    assert_login_not_locked,
    assert_otp_resend_allowed,
    clear_login_lockout,
    consume_otp,
    get_client_ip,
    issue_fresh_access_token_for_profile,
    record_failed_login,
    revoke_profile_sessions,
    rotate_otp_code,
    set_session_cookie,
    validate_otp_submission,
)
from app.services.privacy_service import default_preferences, dump_preferences
from app.api.v1.auth.helpers import (
    ForgotPasswordRequest,
    LoginRequest,
    ResendOTPRequest,
    ResetPasswordRequest,
    SignupRequest,
    VerifyOTPRequest,
    _post_login_billing_hooks,
    _send_user_email_or_raise,
    _upsert_otp_record,
    clear_deleted_email,
    is_admin_email,
    is_email_deleted,
    normalize_email,
    verify_user_password,
)

router = APIRouter()


@router.post("/signup")
def signup_user(payload: SignupRequest, db: Session = Depends(get_db)):
    if not payload.accept_privacy_policy or not payload.accept_data_sharing:
        raise HTTPException(
            status_code=400,
            detail="Accept the privacy policy and the data-sharing statement to create an account.",
        )
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match! Please verify password and re-enter password.")

    clean_email = normalize_email(payload.email)

    existing_profile = db.query(Profile).filter(Profile.email == clean_email).first()
    if existing_profile:
        raise HTTPException(status_code=400, detail="User with this email address already exists! Please sign in.")

    if is_email_deleted(db, clean_email):
        clear_deleted_email(db, clean_email)

    password_hashed = hash_password(payload.password)
    _, otp_code = _upsert_otp_record(
        db,
        email=clean_email,
        username=payload.username,
        password_hash=password_hashed,
        purpose="signup",
    )
    db.commit()

    email_subject = f"Your PocketFi Verification Code: {otp_code}"
    email_body = (
        f"Hi {payload.username},\n\n"
        f"Thank you for registering with PocketFi!\n\n"
        f"Your 6-Digit Email Verification OTP Code is:\n"
        f"=========================================\n"
        f"               {otp_code}\n"
        f"=========================================\n\n"
        f"Please enter this code in the app to complete your account setup.\n\n"
        f"Best regards,\n"
        f"PocketFi Support Team (support@pocketfi.in)"
    )
    _send_user_email_or_raise(clean_email, email_subject, email_body)

    return {
        "status": "otp_sent",
        "email": clean_email,
        "message": f"Verification OTP code sent to {clean_email} from support@pocketfi.in!",
    }


@router.post("/login")
def login_user(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    clean_email = normalize_email(payload.email)
    client_ip = get_client_ip(request)

    assert_login_not_locked(db, clean_email)

    if is_email_deleted(db, clean_email):
        raise HTTPException(
            status_code=401,
            detail="This account was deleted. Please sign up again to create a new account.",
        )

    profile = db.query(Profile).filter(Profile.email == clean_email).first()
    if not profile:
        record_failed_login(db, clean_email, ip_address=client_ip)
        raise HTTPException(
            status_code=401,
            detail="Invalid email address or password. Please try again.",
        )

    profile.is_admin = is_admin_email(clean_email)

    if profile.status == "suspended":
        _, otp_code = _upsert_otp_record(
            db,
            email=clean_email,
            username=profile.name,
            password_hash=profile.password_hash or hash_password(payload.password),
            purpose="reactivate",
        )
        db.commit()

        reactivate_subject = f"PocketFi Account Reactivation Code: {otp_code}"
        reactivate_body = (
            f"Hi {profile.name},\n\n"
            f"Your PocketFi account is currently SUSPENDED.\n\n"
            f"To reactivate your account and log in, please enter the 6-digit Activation OTP code:\n"
            f"=========================================\n"
            f"               {otp_code}\n"
            f"=========================================\n\n"
            f"Best regards,\n"
            f"PocketFi Support Team (support@pocketfi.in)"
        )
        _send_user_email_or_raise(clean_email, reactivate_subject, reactivate_body)

        return {
            "status": "suspended_otp_required",
            "email": clean_email,
            "message": "Account is suspended. A 6-digit reactivation OTP has been sent to your email from support@pocketfi.in.",
        }

    if not verify_user_password(db, clean_email, payload.password, profile):
        record_failed_login(db, clean_email, ip_address=client_ip)
        raise HTTPException(status_code=401, detail="Invalid email address or password. Please try again.")

    clear_login_lockout(db, clean_email)
    db.commit()

    _post_login_billing_hooks(db, profile.user_id)

    token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, token)
    return {
        "status": "active",
        "message": "Login successful!",
        "profile": profile,
    }


@router.post("/verify-otp")
def verify_otp(payload: VerifyOTPRequest, response: Response, db: Session = Depends(get_db)):
    import app.api.v1.auth as auth_pkg

    clean_email = normalize_email(payload.email)
    otp_record = db.query(OTPVerification).filter(OTPVerification.email == clean_email).first()
    validate_otp_submission(db, otp_record, payload.otp_code)
    consume_otp(otp_record)

    profile = db.query(Profile).filter(Profile.email == clean_email).first()
    is_new_user = profile is None
    if not profile:
        user_id = f"user_{secrets.randbelow(90000000) + 10000000}"
        profile = Profile(
            user_id=user_id,
            email=clean_email,
            name=otp_record.username,
            type="personal",
            currency="INR",
            is_admin=is_admin_email(clean_email),
            status="active",
            monthly_take_home=None,
            password_hash=otp_record.password_hash,
            privacy_preferences=dump_preferences(
                default_preferences(
                    accepted=bool(otp_record.privacy_policy_accepted and otp_record.data_sharing_accepted)
                )
            ),
        )
        db.add(profile)
    else:
        profile.status = "active"
        profile.is_admin = is_admin_email(clean_email)
        profile.password_hash = otp_record.password_hash

    clear_deleted_email(db, clean_email)
    db.commit()
    db.refresh(profile)

    _post_login_billing_hooks(db, profile.user_id, is_new_user=is_new_user)

    welcome_subject = "Welcome to PocketFi — Your Fiduciary Financial Operating System!"
    welcome_body = (
        f"Welcome {profile.name} to PocketFi!\n\n"
        f"Your account has been successfully verified and activated.\n\n"
        f"Best regards,\n"
        f"PocketFi Support Team\n"
        f"support@pocketfi.in"
    )
    auth_pkg.send_email(to_email=clean_email, subject=welcome_subject, body_text=welcome_body)

    token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, token)
    return {
        "status": "success",
        "message": "Account successfully verified! Welcome email sent.",
        "profile": profile,
    }


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    clean_email = normalize_email(payload.email)

    if is_email_deleted(db, clean_email):
        raise HTTPException(status_code=404, detail="No account found for this email. Please sign up first.")

    profile = db.query(Profile).filter(Profile.email == clean_email).first()
    if not profile:
        raise HTTPException(status_code=404, detail="No account found for this email. Please sign up first.")

    otp_record = db.query(OTPVerification).filter(OTPVerification.email == clean_email).first()
    if not otp_record:
        otp_record = OTPVerification(
            email=clean_email,
            username=profile.name,
            password_hash=profile.password_hash or hash_password("placeholder"),
            otp_code="000000",
            is_verified=False,
        )
        db.add(otp_record)
        db.flush()
    else:
        otp_record.username = profile.name
    otp_code = rotate_otp_code(otp_record, purpose="reset")
    db.commit()

    email_subject = f"PocketFi Password Reset Code: {otp_code}"
    email_body = (
        f"Hi {profile.name},\n\n"
        f"You requested a password reset for your PocketFi account.\n\n"
        f"Your 6-Digit Password Reset OTP Code is:\n"
        f"=========================================\n"
        f"               {otp_code}\n"
        f"=========================================\n\n"
        f"If you did not request this, please ignore this email.\n\n"
        f"Best regards,\n"
        f"PocketFi Support Team (support@pocketfi.in)"
    )
    _send_user_email_or_raise(clean_email, email_subject, email_body)

    return {
        "status": "otp_sent",
        "email": clean_email,
        "message": f"Password reset OTP sent to {clean_email} from support@pocketfi.in.",
    }


def _ensure_otp_for_profile(db: Session, clean_email: str, profile: Profile) -> OTPVerification:
    otp_record = db.query(OTPVerification).filter(OTPVerification.email == clean_email).first()
    if not otp_record:
        otp_record = OTPVerification(
            email=clean_email,
            username=profile.name,
            password_hash=profile.password_hash or hash_password("placeholder"),
            otp_code="000000",
            is_verified=False,
        )
        db.add(otp_record)
        db.flush()
    return otp_record


@router.post("/resend-otp")
def resend_otp(payload: ResendOTPRequest, db: Session = Depends(get_db)):
    clean_email = normalize_email(payload.email)
    purpose = payload.purpose

    if purpose == "signup":
        if db.query(Profile).filter(Profile.email == clean_email).first():
            raise HTTPException(status_code=400, detail="User with this email address already exists! Please sign in.")
        otp_record = db.query(OTPVerification).filter(OTPVerification.email == clean_email).first()
        if not otp_record:
            raise HTTPException(status_code=404, detail="No pending signup found for this email. Please sign up again.")
        assert_otp_resend_allowed(otp_record)
        otp_code = rotate_otp_code(otp_record, purpose="signup")
        db.commit()
        email_body = (
            f"Hi {otp_record.username},\n\nYour new 6-Digit Email Verification OTP Code is:\n"
            f"=========================================\n               {otp_code}\n"
            f"=========================================\n\nBest regards,\nPocketFi Support Team (support@pocketfi.in)"
        )
        _send_user_email_or_raise(clean_email, f"Your PocketFi Verification Code: {otp_code}", email_body)
        return {
            "status": "otp_sent",
            "email": clean_email,
            "message": f"Verification OTP code resent to {clean_email}.",
            "resend_cooldown_seconds": settings.OTP_RESEND_COOLDOWN_SECONDS,
        }

    profile = db.query(Profile).filter(Profile.email == clean_email).first()
    if not profile:
        raise HTTPException(status_code=404, detail="No account found for this email.")

    if purpose == "reactivate":
        if profile.status != "suspended":
            raise HTTPException(status_code=400, detail="Account is not suspended.")
        otp_record = _ensure_otp_for_profile(db, clean_email, profile)
        assert_otp_resend_allowed(otp_record)
        otp_code = rotate_otp_code(otp_record, purpose="reactivate")
        db.commit()
        email_body = (
            f"Hi {profile.name},\n\nYour new 6-digit Activation OTP code is:\n"
            f"=========================================\n               {otp_code}\n"
            f"=========================================\n\nBest regards,\nPocketFi Support Team (support@pocketfi.in)"
        )
        _send_user_email_or_raise(clean_email, f"PocketFi Account Reactivation Code: {otp_code}", email_body)
        return {
            "status": "otp_sent",
            "email": clean_email,
            "message": "Reactivation code resent to your email.",
            "resend_cooldown_seconds": settings.OTP_RESEND_COOLDOWN_SECONDS,
        }

    if purpose == "reset":
        otp_record = _ensure_otp_for_profile(db, clean_email, profile)
        assert_otp_resend_allowed(otp_record)
        otp_code = rotate_otp_code(otp_record, purpose="reset")
        db.commit()
        email_body = (
            f"Hi {profile.name},\n\nYour new 6-Digit Password Reset OTP Code is:\n"
            f"=========================================\n               {otp_code}\n"
            f"=========================================\n\nBest regards,\nPocketFi Support Team (support@pocketfi.in)"
        )
        _send_user_email_or_raise(clean_email, f"PocketFi Password Reset Code: {otp_code}", email_body)
        return {
            "status": "otp_sent",
            "email": clean_email,
            "message": f"Password reset OTP resent to {clean_email}.",
            "resend_cooldown_seconds": settings.OTP_RESEND_COOLDOWN_SECONDS,
        }

    raise HTTPException(status_code=400, detail="Invalid OTP resend purpose.")


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, response: Response, db: Session = Depends(get_db)):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match! Please verify and re-enter.")

    clean_email = normalize_email(payload.email)
    otp_record = db.query(OTPVerification).filter(OTPVerification.email == clean_email).first()
    validate_otp_submission(db, otp_record, payload.otp_code)

    profile = db.query(Profile).filter(Profile.email == clean_email).first()
    if not profile:
        raise HTTPException(status_code=404, detail="No account found for this email.")

    password_hashed = hash_password(payload.password)
    profile.password_hash = password_hashed
    profile.status = "active"
    profile.is_admin = is_admin_email(clean_email)
    otp_record.password_hash = password_hashed
    consume_otp(otp_record)
    revoke_profile_sessions(db, profile, reason="password_reset")
    db.refresh(profile)

    token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, token)
    return {
        "status": "success",
        "message": "Password reset successful! You can now sign in with your new password.",
        "profile": profile,
    }
