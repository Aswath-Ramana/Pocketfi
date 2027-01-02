"""Unit tests for targeted security hardening fixes (no live DB required)."""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi import HTTPException

from app.api.mcp.keys import generate_api_key
from app.api.mcp.router import _authenticate_mcp_key
from app.api.v1 import pin_lock
from app.core.password import (
    LEGACY_PBKDF2_ITERATIONS,
    PBKDF2_ITERATIONS,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.core.security import (
    MAX_SESSION_HARD_CEILING_DAYS,
    create_access_token,
    decode_access_token,
)


def test_password_hash_uses_600k_and_verifies_legacy_100k():
    new_hash = hash_password("S3cure!Passw0rd")
    assert new_hash.startswith(f"pbkdf2_sha256${PBKDF2_ITERATIONS}$")
    assert verify_password("S3cure!Passw0rd", new_hash) is True
    assert verify_password("wrong", new_hash) is False
    assert needs_rehash(new_hash) is False

    # Build a legacy 100k-iteration <salt>$<hex> hash
    salt = secrets.token_hex(16)
    legacy_digest = hashlib.pbkdf2_hmac(
        "sha256",
        b"Legacy!Pass",
        salt.encode("utf-8"),
        LEGACY_PBKDF2_ITERATIONS,
    )
    legacy_hash = f"{salt}${legacy_digest.hex()}"
    assert verify_password("Legacy!Pass", legacy_hash) is True
    assert verify_password("wrong", legacy_hash) is False
    assert needs_rehash(legacy_hash) is True


def test_jwt_always_emits_exp_with_30_day_ceiling():
    before = datetime.now(timezone.utc)
    token = create_access_token({"sub": "u_test", "tv": 1}, session_until_logout=True)
    decoded = decode_access_token(token)
    assert "exp" in decoded
    exp_dt = datetime.fromtimestamp(decoded["exp"], tz=timezone.utc)
    delta = exp_dt - before
    assert timedelta(days=MAX_SESSION_HARD_CEILING_DAYS - 1) < delta <= timedelta(
        days=MAX_SESSION_HARD_CEILING_DAYS, minutes=1
    )

    # Tokens missing exp must be rejected
    no_exp = jwt.encode(
        {"sub": "u_test", "iat": int(before.timestamp())},
        "secret",
        algorithm="HS256",
    )
    with pytest.raises(jwt.PyJWTError):
        decode_access_token(no_exp)


def test_pin_lockout_after_five_failures_and_reset():
    lockout_store: dict[str, SimpleNamespace] = {}

    class FakeQuery:
        def __init__(self, model):
            self.model = model
            self._key = None

        def filter(self, expr):
            self._key = expr.right.value
            return self

        def first(self):
            return lockout_store.get(self._key)

    fake_db = MagicMock()
    fake_db.query.side_effect = lambda m: FakeQuery(m)
    fake_db.add.side_effect = lambda row: lockout_store.__setitem__(row.email, row)

    user_id = "user_pin_test"
    for i in range(1, pin_lock.PIN_MAX_FAILED_ATTEMPTS):
        attempts = pin_lock.record_pin_failure(fake_db, user_id)
        assert attempts == i
        pin_lock.assert_pin_not_locked(fake_db, user_id)

    # 5th failed attempt triggers lockout
    attempts = pin_lock.record_pin_failure(fake_db, user_id)
    assert attempts == pin_lock.PIN_MAX_FAILED_ATTEMPTS

    with pytest.raises(HTTPException) as exc:
        pin_lock.assert_pin_not_locked(fake_db, user_id)
    assert exc.value.status_code == 429
    assert "Retry-After" in (exc.value.headers or {})

    # Reset unlocks cleanly
    pin_lock.reset_pin_lockout(fake_db, user_id)
    pin_lock.assert_pin_not_locked(fake_db, user_id)


def test_mcp_authenticate_sets_rls_user_context():
    plaintext, _, key_hash = generate_api_key()
    fake_key = SimpleNamespace(
        id="k_1",
        user_id="user_mcp_owner",
        key_hash=key_hash,
        revoked_at=None,
        rate_limit_per_min=60,
    )
    fake_request = SimpleNamespace(headers={"authorization": f"Bearer {plaintext}"})
    fake_db = MagicMock()
    fake_db.query.return_value.filter.return_value.first.return_value = fake_key

    with patch("app.api.mcp.router._set_rls_user_context") as mock_rls:
        resolved = _authenticate_mcp_key(fake_request, fake_db)
        assert resolved is fake_key
        mock_rls.assert_called_once_with(fake_db, "user_mcp_owner")
