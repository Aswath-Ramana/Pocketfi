"""4-digit App PIN lock endpoints using PBKDF2-HMAC-SHA256.

Security invariant (Guardrail #5): `app_pin_hash` MUST NEVER be serialized in
any API response. Verification uses constant-time `hmac.compare_digest`.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import AuthLoginLockout, Profile

router = APIRouter(prefix="/auth/pin", tags=["App PIN Lock"])

_PIN_PATTERN = re.compile(r"^\d{4}$")
_PBKDF2_ALGO = "pbkdf2_sha256"
_PBKDF2_ITERATIONS = 200_000
_SALT_BYTES = 16
PIN_MAX_FAILED_ATTEMPTS = 5
PIN_LOCKOUT_MINUTES = 15


def _pin_lockout_key(user_id: str) -> str:
    return f"pin:{user_id}"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def assert_pin_not_locked(db: Session, user_id: str) -> None:
    key = _pin_lockout_key(user_id)
    row = db.query(AuthLoginLockout).filter(AuthLoginLockout.email == key).first()
    if not row or not row.locked_until:
        return
    locked_until = row.locked_until
    if locked_until.tzinfo is None:
        locked_until = locked_until.replace(tzinfo=timezone.utc)
    now = _utcnow()
    if locked_until <= now:
        row.failed_attempts = 0
        row.locked_until = None
        db.commit()
        return
    retry_after = max(1, int((locked_until - now).total_seconds()))
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"Too many failed PIN attempts. Try again in {max(1, (retry_after + 59) // 60)} minute(s).",
        headers={"Retry-After": str(retry_after)},
    )


def record_pin_failure(db: Session, user_id: str) -> int:
    key = _pin_lockout_key(user_id)
    row = db.query(AuthLoginLockout).filter(AuthLoginLockout.email == key).first()
    if not row:
        row = AuthLoginLockout(email=key, failed_attempts=0)
        db.add(row)
    row.failed_attempts = int(row.failed_attempts or 0) + 1
    if row.failed_attempts >= PIN_MAX_FAILED_ATTEMPTS:
        row.locked_until = _utcnow() + timedelta(minutes=PIN_LOCKOUT_MINUTES)
    db.commit()
    return row.failed_attempts


def reset_pin_lockout(db: Session, user_id: str) -> None:
    key = _pin_lockout_key(user_id)
    row = db.query(AuthLoginLockout).filter(AuthLoginLockout.email == key).first()
    if row and (row.failed_attempts or row.locked_until):
        row.failed_attempts = 0
        row.locked_until = None
        db.commit()


class PinPayload(BaseModel):
    pin: str = Field(..., description="Exactly 4 numeric digits")


def _validate_pin(pin: str) -> str:
    if not isinstance(pin, str) or not _PIN_PATTERN.match(pin):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="PIN must be exactly 4 numeric digits.",
        )
    return pin


def hash_pin(pin: str, *, iterations: int = _PBKDF2_ITERATIONS) -> str:
    """Hash a 4-digit PIN with PBKDF2-HMAC-SHA256 and a random salt."""
    _validate_pin(pin)
    salt = secrets.token_bytes(_SALT_BYTES)
    derived = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, iterations)
    return f"{_PBKDF2_ALGO}${iterations}${salt.hex()}${derived.hex()}"


def verify_pin_hash(pin: str, stored_hash: str | None) -> bool:
    """Constant-time verification of a 4-digit PIN against a stored PBKDF2 hash."""
    if not stored_hash or not isinstance(pin, str) or not _PIN_PATTERN.match(pin):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 4 or parts[0] != _PBKDF2_ALGO:
        return False
    try:
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected_digest = bytes.fromhex(parts[3])
    except (ValueError, TypeError):
        return False
    if iterations <= 0 or not salt or not expected_digest:
        return False
    actual_digest = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual_digest, expected_digest)


def _get_profile(db: Session, user_id: str) -> Profile:
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile not found.")
    return profile


@router.get("/status")
def get_pin_status(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    profile = _get_profile(db, current_user["user_id"])
    return {"enabled": bool(profile.app_pin_enabled and profile.app_pin_hash)}


@router.post("/setup")
def setup_pin(
    payload: PinPayload,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    pin = _validate_pin(payload.pin)
    profile = _get_profile(db, current_user["user_id"])
    profile.app_pin_hash = hash_pin(pin)
    profile.app_pin_enabled = True
    db.commit()
    return {"enabled": True, "status": "configured"}


@router.post("/verify")
def verify_pin(
    payload: PinPayload,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    user_id = current_user["user_id"]
    assert_pin_not_locked(db, user_id)
    pin = _validate_pin(payload.pin)
    profile = _get_profile(db, user_id)
    if not profile.app_pin_enabled or not profile.app_pin_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="App PIN lock is not enabled.",
        )
    if not verify_pin_hash(pin, profile.app_pin_hash):
        attempts = record_pin_failure(db, user_id)
        if attempts >= PIN_MAX_FAILED_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many failed PIN attempts. Account PIN locked for {PIN_LOCKOUT_MINUTES} minutes.",
                headers={"Retry-After": str(PIN_LOCKOUT_MINUTES * 60)},
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid PIN.",
        )
    reset_pin_lockout(db, user_id)
    return {"valid": True}


@router.delete("")
def disable_pin(
    payload: PinPayload,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user_id = current_user["user_id"]
    assert_pin_not_locked(db, user_id)
    pin = _validate_pin(payload.pin)
    profile = _get_profile(db, user_id)
    if not profile.app_pin_enabled or not profile.app_pin_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="App PIN lock is not enabled.",
        )
    if not verify_pin_hash(pin, profile.app_pin_hash):
        attempts = record_pin_failure(db, user_id)
        if attempts >= PIN_MAX_FAILED_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many failed PIN attempts. Account PIN locked for {PIN_LOCKOUT_MINUTES} minutes.",
                headers={"Retry-After": str(PIN_LOCKOUT_MINUTES * 60)},
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid PIN.",
        )
    reset_pin_lockout(db, user_id)
    profile.app_pin_hash = None
    profile.app_pin_enabled = False
    db.commit()
    return {"enabled": False, "status": "disabled"}
