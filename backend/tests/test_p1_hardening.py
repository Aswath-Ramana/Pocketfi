"""Regression tests for P1 pre-launch hardening controls."""

from __future__ import annotations

import json
import time

from app.core import rate_limiter
from app.core.config import Settings
from app.core.http_client import SimpleCircuitBreaker
from app.services.email import _mask_email
from app.services.ledger_audit_service import get_audit_trail
from tests.conftest import auth_headers_for, create_test_profile


def test_secret_key_has_no_public_hardcoded_default():
    assert Settings.model_fields["SECRET_KEY"].default == ""
    dev_cfg = Settings(ENVIRONMENT="development", SECRET_KEY="", JWT_SECRET_KEY="")
    assert len(dev_cfg.SECRET_KEY) >= 32
    assert not dev_cfg.SECRET_KEY.startswith("pocketfi_")


def test_email_pii_masking():
    assert _mask_email("aswath@pocketfi.in") == "a***@pocketfi.in"
    assert _mask_email("invalid-address") == "***"
    assert _mask_email("") == "***"


def test_circuit_breaker_trips_and_recovers():
    cb = SimpleCircuitBreaker(failure_threshold=2, recovery_seconds=0.05)
    assert not cb.is_open("gemini")
    cb.record_failure("gemini")
    assert not cb.is_open("gemini")
    cb.record_failure("gemini")
    assert cb.is_open("gemini")

    time.sleep(0.06)
    assert not cb.is_open("gemini")  # half-open probe allowed
    cb.record_success("gemini")
    assert not cb.is_open("gemini")


def test_rate_limiter_evicts_expired_keys():
    rate_limiter.reset_rate_limits()
    now = time.time()
    for idx in range(25):
        rate_limiter._memory_rate_limits[f"anonymous:stale_{idx}"] = [now - 3600]
    rate_limiter._memory_last_sweep_ts = 0.0

    # Trigger an in-memory sweep via a dummy request
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/v1/public/calculators",
        "headers": [],
        "query_string": b"",
        "client": ("127.0.0.1", 50000),
    }
    req = __import__("starlette.requests", fromlist=["Request"]).Request(scope)
    exceeded, _, _, _ = rate_limiter.check_rate_limit(req)
    assert not exceeded
    stale_left = [k for k in rate_limiter._memory_rate_limits if "stale_" in k]
    assert stale_left == []


def test_audit_trail_fails_closed_on_malformed_entity_id(db):
    profile = create_test_profile(db)
    res = get_audit_trail(db, profile.user_id, entity_id="not-a-uuid")
    assert res == {"total": 0, "limit": 50, "offset": 0, "items": []}


def test_streaming_account_data_export_produces_valid_json(db, api_client):
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)

    acc = api_client.post(
        "/api/v1/accounts",
        json={"name": "Export Bank", "type": "bank", "balance": "250.00", "opening_balance": "250.00"},
        headers=headers,
    )
    assert acc.status_code in (200, 201)
    tx = api_client.post(
        "/api/v1/ledger/transactions",
        json={
            "account_id": acc.json()["id"],
            "amount": "49.99",
            "type": "expense",
            "category": "Food & Dining",
            "transaction_date": "2026-10-20",
        },
        headers=headers,
    )
    assert tx.status_code in (200, 201)

    exp = api_client.get("/api/v1/account/export", headers=headers)
    assert exp.status_code == 200
    body = json.loads(exp.text)
    assert body["profile"]["user_id"] == profile.user_id
    assert len(body["accounts"]) == 1
    assert len(body["transactions"]) == 1
    assert body["transactions"][0]["amount"] == 49.99
