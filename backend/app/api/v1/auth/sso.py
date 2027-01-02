import secrets
from typing import Dict, Any
from fastapi import APIRouter, Body, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.password import hash_password
from app.models.user import Profile
from app.services.auth_security_service import (
    issue_fresh_access_token_for_profile,
    set_session_cookie,
)
from app.api.v1.auth.helpers import (
    _post_login_billing_hooks,
    _send_user_email_or_raise,
    _upsert_otp_record,
    is_admin_email,
    is_email_deleted,
    normalize_email,
)

router = APIRouter()


def extract_clerk_jwt_email(decoded: Dict[str, Any]) -> str | None:
    direct = decoded.get("email") or decoded.get("primary_email")
    if direct:
        return normalize_email(str(direct))

    primary = decoded.get("primary_email_address")
    if isinstance(primary, str) and "@" in primary:
        return normalize_email(primary)
    if isinstance(primary, dict) and primary.get("email_address"):
        return normalize_email(str(primary["email_address"]))

    email_addresses = decoded.get("email_addresses")
    if isinstance(email_addresses, list) and email_addresses:
        first = email_addresses[0]
        if isinstance(first, dict) and first.get("email_address"):
            return normalize_email(str(first["email_address"]))
        if isinstance(first, str):
            return normalize_email(first)

    for key, value in decoded.items():
        if "email" in str(key).lower() and value and isinstance(value, str) and "@" in value:
            return normalize_email(value)
    return None


@router.post("/sso-login")
def sso_login_user(response: Response, payload: Dict[str, Any] = Body(...), db: Session = Depends(get_db)):
    import app.api.v1.auth as auth_pkg

    clerk_token = payload.get("clerk_token") or payload.get("token")
    if not clerk_token:
        raise HTTPException(
            status_code=401,
            detail="SSO requires an authenticated provider token. Please complete OAuth or use email/password login.",
        )

    # 1. Cryptographically verify the Clerk token signature, issuer, and expiration
    decoded = auth_pkg.verify_clerk_token(clerk_token)
    clerk_user_id = decoded.get("sub")
    if not clerk_user_id:
        raise HTTPException(status_code=401, detail="Invalid SSO token: missing subject (sub) claim.")

    # 2. Extract verified email strictly from token claims or Clerk Backend API
    token_email = auth_pkg.extract_clerk_jwt_email(decoded)
    if token_email:
        if not auth_pkg.clerk_email_is_verified(decoded):
            raise HTTPException(status_code=401, detail="The SSO email address is not verified.")
        clean_email = token_email
    else:
        clean_email = auth_pkg.fetch_clerk_user_email(clerk_user_id)

    if not clean_email or "@" not in clean_email:
        raise HTTPException(
            status_code=401,
            detail="Could not verify an authenticated email address from the SSO provider.",
        )

    clean_email = normalize_email(clean_email)

    if is_email_deleted(db, clean_email):
        raise HTTPException(
            status_code=403,
            detail="This account was deleted. Please sign up again with email and password.",
        )

    token_name = decoded.get("name")
    user_name = token_name.strip() if isinstance(token_name, str) and token_name.strip() else None
    try:
        profile = db.query(Profile).filter(Profile.email == clean_email).first()
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to reach the profile database. Check DATABASE_URL and try again.",
        ) from exc

    if profile and profile.status == "suspended":
        _, otp_code = _upsert_otp_record(
            db,
            email=clean_email,
            username=profile.name,
            password_hash=profile.password_hash or hash_password("placeholder"),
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

    if not profile:
        display_name = user_name or clean_email.split("@")[0]
        _, otp_code = _upsert_otp_record(
            db,
            email=clean_email,
            username=display_name,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            purpose="signup",
        )
        db.commit()

        verify_subject = f"PocketFi Verification Code: {otp_code}"
        verify_body = (
            f"Hi {display_name},\n\n"
            f"Welcome to PocketFi! You connected with Google SSO.\n\n"
            f"To verify your email and finish creating your account, please enter this 6-digit OTP code:\n"
            f"=========================================\n"
            f"               {otp_code}\n"
            f"=========================================\n\n"
            f"If you did not request this, you can safely ignore this email.\n\n"
            f"Best regards,\n"
            f"PocketFi Support Team (support@pocketfi.in)"
        )
        _send_user_email_or_raise(clean_email, verify_subject, verify_body)

        return {
            "status": "otp_required",
            "purpose": "signup",
            "email": clean_email,
            "message": f"Verification OTP sent to {clean_email}. Enter the 6-digit code to finish creating your account.",
        }

    if user_name:
        profile.name = user_name
    profile.is_admin = is_admin_email(clean_email)
    db.commit()
    db.refresh(profile)

    _post_login_billing_hooks(db, profile.user_id)

    token = issue_fresh_access_token_for_profile(db, profile)
    set_session_cookie(response, token)
    return {
        "status": "success",
        "message": "SSO Authentication successful",
        "profile": profile,
    }
