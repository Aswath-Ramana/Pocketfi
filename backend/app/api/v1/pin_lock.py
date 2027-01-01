"""4-digit App PIN lock endpoints using PBKDF2-HMAC-SHA256.

Security invariant (Guardrail #5): `app_pin_hash` MUST NEVER be serialized in
any API response. Verification uses constant-time `hmac.compare_digest`.
"""

from __future__ import annotations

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
from app.models.user import Profile

router = APIRouter(prefix="/auth/pin", tags=["App PIN Lock"])

_PIN_PATTERN = re.compile(r"^\d{4}$")
_PBKDF2_ALGO = "pbkdf2_sha256"
_PBKDF2_ITERATIONS = 200_000
_SALT_BYTES = 16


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
    pin = _validate_pin(payload.pin)
    profile = _get_profile(db, current_user["user_id"])
    if not profile.app_pin_enabled or not profile.app_pin_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="App PIN lock is not enabled.",
        )
    if not verify_pin_hash(pin, profile.app_pin_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid PIN.",
        )
    return {"valid": True}


@router.delete("")
def disable_pin(
    payload: PinPayload,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    pin = _validate_pin(payload.pin)
    profile = _get_profile(db, current_user["user_id"])
    if not profile.app_pin_enabled or not profile.app_pin_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="App PIN lock is not enabled.",
        )
    if not verify_pin_hash(pin, profile.app_pin_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid PIN.",
        )
    profile.app_pin_hash = None
    profile.app_pin_enabled = False
    db.commit()
    return {"enabled": False, "status": "disabled"}
