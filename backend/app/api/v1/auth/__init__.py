from fastapi import APIRouter

from app.core.config import settings
from app.core.database import get_db
from app.core.password import hash_password, is_legacy_plaintext, verify_password
from app.core.security import (
    clerk_email_is_verified,
    fetch_clerk_user_email,
    get_current_user,
    verify_clerk_token,
)
from app.models.user import DeletedEmail, OTPVerification, Profile
from app.schemas.user import OnboardingStateUpdate, ProfileResponse, ProfileUpdate
from app.services.auth_security_service import (
    assert_login_not_locked,
    assert_otp_resend_allowed,
    clear_login_lockout,
    clear_session_cookie,
    consume_otp,
    get_client_ip,
    issue_access_token_for_profile,
    issue_fresh_access_token_for_profile,
    record_failed_login,
    revoke_profile_sessions,
    rotate_otp_code,
    set_session_cookie,
    validate_otp_submission,
)
from app.services.billing_pricing_service import ensure_login_upgrade_notification, start_wealth_trial
from app.services.email import send_email
from app.services.erasure_service import erase_user_data
from app.services.onboarding_service import get_onboarding_state, update_onboarding_state
from app.services.privacy_service import (
    default_preferences,
    dump_preferences,
    public_policy,
    read_preferences,
)
from app.api.v1.auth.helpers import (
    ForgotPasswordRequest,
    LoginRequest,
    PrivacyUpdate,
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
from app.api.v1.auth.sso import extract_clerk_jwt_email, router as sso_router, sso_login_user
from app.api.v1.auth.email_otp import (
    forgot_password,
    login_user,
    resend_otp,
    reset_password,
    router as email_otp_router,
    signup_user,
    verify_otp,
)
from app.api.v1.auth.profile import (
    delete_current_user_account,
    get_current_profile,
    logout_user,
    patch_onboarding_state,
    read_onboarding_state,
    read_privacy,
    refresh_session,
    router as profile_router,
    suspend_current_user,
    sync_user_profile,
    update_privacy,
    update_user_profile,
)

router = APIRouter(prefix="/auth", tags=["Authentication & User Sync"])
router.include_router(email_otp_router)
router.include_router(sso_router)
router.include_router(profile_router)

__all__ = [
    "router",
    "SignupRequest",
    "LoginRequest",
    "VerifyOTPRequest",
    "ForgotPasswordRequest",
    "ResetPasswordRequest",
    "ResendOTPRequest",
    "PrivacyUpdate",
    "signup_user",
    "sso_login_user",
    "login_user",
    "refresh_session",
    "logout_user",
    "read_privacy",
    "update_privacy",
    "verify_otp",
    "forgot_password",
    "resend_otp",
    "reset_password",
    "suspend_current_user",
    "delete_current_user_account",
    "sync_user_profile",
    "get_current_profile",
    "update_user_profile",
    "read_onboarding_state",
    "patch_onboarding_state",
    "_post_login_billing_hooks",
    "_send_user_email_or_raise",
    "_upsert_otp_record",
    "is_admin_email",
    "normalize_email",
    "is_email_deleted",
    "clear_deleted_email",
    "verify_user_password",
    "extract_clerk_jwt_email",
    "verify_clerk_token",
    "clerk_email_is_verified",
    "fetch_clerk_user_email",
    "get_current_user",
    "send_email",
    "erase_user_data",
    "start_wealth_trial",
    "ensure_login_upgrade_notification",
    "get_onboarding_state",
    "update_onboarding_state",
    "default_preferences",
    "dump_preferences",
    "public_policy",
    "read_preferences",
    "issue_access_token_for_profile",
    "issue_fresh_access_token_for_profile",
    "revoke_profile_sessions",
    "set_session_cookie",
    "clear_session_cookie",
    "assert_login_not_locked",
    "record_failed_login",
    "clear_login_lockout",
    "get_client_ip",
    "rotate_otp_code",
    "validate_otp_submission",
    "consume_otp",
    "assert_otp_resend_allowed",
    "hash_password",
    "verify_password",
    "is_legacy_plaintext",
    "Profile",
    "OTPVerification",
    "DeletedEmail",
    "ProfileResponse",
    "ProfileUpdate",
    "OnboardingStateUpdate",
    "settings",
    "get_db",
]
