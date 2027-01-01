"""Unit tests for Wave 2 Mobile Trust features:
- 4-digit App PIN lock API (PBKDF2-SHA256 + constant-time verify, Guardrail #5)
- Insurance adequacy scoring in financial_health_service
- Actionable habit quests, unusual-spend alerts, and weekly digest
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import uuid

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.pin_lock import hash_pin, router as pin_router, verify_pin_hash
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.finance import Account, Asset, Liability, Transaction
from app.services.engagement.habit_quests import (
    build_weekly_digest,
    detect_unusual_spend_alerts,
    generate_actionable_habit_quests,
)
from app.services.financial_health_service import (
    HEALTH_COVER_MIN_INDIVIDUAL,
    HEALTH_COVER_RECOMMENDED,
    calculate_financial_health_score,
    evaluate_insurance_adequacy,
)
from tests.conftest import create_test_profile


def _make_pin_client(db, user_id: str) -> TestClient:
    app = FastAPI()
    app.include_router(pin_router, prefix="/api/v1")

    def _override_db():
        yield db

    def _override_user():
        return {"user_id": user_id}

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_user
    return TestClient(app)


def _assert_no_pin_hash_leaked(payload, raw_text: str) -> None:
    assert "app_pin_hash" not in raw_text
    assert "pbkdf2_sha256" not in raw_text
    if isinstance(payload, dict):
        assert "app_pin_hash" not in payload


def test_pin_hash_uses_salted_pbkdf2_and_verifies():
    h1 = hash_pin("1234")
    h2 = hash_pin("1234")
    assert h1.startswith("pbkdf2_sha256$")
    assert h1 != h2  # random salt per hash
    assert verify_pin_hash("1234", h1) is True
    assert verify_pin_hash("9999", h1) is False
    assert verify_pin_hash("12", h1) is False
    assert verify_pin_hash("1234", None) is False


def test_pin_api_lifecycle_never_exposes_hash(db):
    profile = create_test_profile(db)
    client = _make_pin_client(db, profile.user_id)

    # Initial status is disabled
    r_status = client.get("/api/v1/auth/pin/status")
    assert r_status.status_code == 200
    assert r_status.json() == {"enabled": False}
    _assert_no_pin_hash_leaked(r_status.json(), r_status.text)

    # Reject non-4-digit PIN
    r_bad = client.post("/api/v1/auth/pin/setup", json={"pin": "12ab"})
    assert r_bad.status_code == 400
    _assert_no_pin_hash_leaked(r_bad.json(), r_bad.text)

    # Setup valid PIN
    r_setup = client.post("/api/v1/auth/pin/setup", json={"pin": "4826"})
    assert r_setup.status_code == 200
    assert r_setup.json()["enabled"] is True
    _assert_no_pin_hash_leaked(r_setup.json(), r_setup.text)

    db.refresh(profile)
    assert profile.app_pin_enabled is True
    assert profile.app_pin_hash is not None
    assert profile.app_pin_hash != "4826"
    assert profile.app_pin_hash.startswith("pbkdf2_sha256$")

    # Status now enabled, still no hash
    r_status2 = client.get("/api/v1/auth/pin/status")
    assert r_status2.status_code == 200
    assert r_status2.json() == {"enabled": True}
    _assert_no_pin_hash_leaked(r_status2.json(), r_status2.text)
    assert profile.app_pin_hash not in r_status2.text

    # Wrong PIN fails verify
    r_wrong = client.post("/api/v1/auth/pin/verify", json={"pin": "0000"})
    assert r_wrong.status_code == 401
    _assert_no_pin_hash_leaked(r_wrong.json(), r_wrong.text)

    # Correct PIN passes verify
    r_ok = client.post("/api/v1/auth/pin/verify", json={"pin": "4826"})
    assert r_ok.status_code == 200
    assert r_ok.json() == {"valid": True}
    _assert_no_pin_hash_leaked(r_ok.json(), r_ok.text)

    # Disable rejects wrong PIN
    r_del_wrong = client.request("DELETE", "/api/v1/auth/pin", json={"pin": "1111"})
    assert r_del_wrong.status_code == 401
    _assert_no_pin_hash_leaked(r_del_wrong.json(), r_del_wrong.text)

    # Disable succeeds with correct PIN and clears hash
    r_del = client.request("DELETE", "/api/v1/auth/pin", json={"pin": "4826"})
    assert r_del.status_code == 200
    assert r_del.json()["enabled"] is False
    _assert_no_pin_hash_leaked(r_del.json(), r_del.text)

    db.refresh(profile)
    assert profile.app_pin_enabled is False
    assert profile.app_pin_hash is None


def test_insurance_adequacy_scoring_and_health_integration(db):
    # Pure evaluator: underinsured
    low = evaluate_insurance_adequacy(
        annual_income=1_200_000,
        total_liabilities=2_000_000,
        term_cover_amount=5_000_000,
        health_cover_amount=300_000,
    )
    assert low["status"] == "underinsured"
    assert low["term"]["recommended_min"] == 14_000_000.0
    assert low["term"]["shortfall"] == 9_000_000.0
    assert low["health"]["min_individual_floor"] == HEALTH_COVER_MIN_INDIVIDUAL
    assert low["health"]["recommended_floor"] == HEALTH_COVER_RECOMMENDED
    assert low["health"]["status"] == "underinsured"

    # Pure evaluator: strong
    strong = evaluate_insurance_adequacy(
        annual_income=1_000_000,
        total_liabilities=1_000_000,
        term_cover_amount=20_000_000,
        health_cover_amount=1_500_000,
    )
    assert strong["status"] == "strong"
    assert strong["score"] == 100.0
    assert strong["term"]["shortfall"] == 0.0
    assert strong["health"]["shortfall"] == 0.0

    # Integration with calculate_financial_health_score
    profile = create_test_profile(db)
    profile.monthly_take_home = Decimal("100000.00")
    profile.term_cover_amount = Decimal("0.00")
    profile.health_cover_amount = Decimal("200000.00")
    db.commit()

    score = calculate_financial_health_score(db, profile.user_id)
    for key in (
        "score",
        "max_score",
        "grade",
        "breakdown",
        "breakdown_locked",
        "top_opportunity",
        "opportunities",
        "plan_tier",
        "inputs",
        "planner_readiness_pct",
        "insurance_adequacy",
    ):
        assert key in score

    assert score["max_score"] == 100
    assert score["insurance_adequacy"]["status"] == "underinsured"
    assert score["inputs"]["term_cover_amount"] == 0.0
    assert score["inputs"]["health_cover_amount"] == 200_000.0


def test_actionable_habit_quests_and_unusual_spend_detection(db):
    profile = create_test_profile(db)
    today = date.today()
    account = Account(
        id=uuid.uuid4(),
        user_id=profile.user_id,
        name="Primary Bank",
        type="bank",
        balance=Decimal("50000.00"),
    )
    db.add(account)

    # Pending / uncategorized transaction
    db.add(
        Transaction(
            id=uuid.uuid4(),
            user_id=profile.user_id,
            account_id=account.id,
            amount=Decimal("450.00"),
            type="expense",
            category="General",
            status="pending",
            transaction_date=today - timedelta(days=1),
        )
    )
    # Historical baseline dining expenses
    for days_ago in (45, 35, 25):
        db.add(
            Transaction(
                id=uuid.uuid4(),
                user_id=profile.user_id,
                account_id=account.id,
                amount=Decimal("1000.00"),
                type="expense",
                category="Dining",
                status="posted",
                transaction_date=today - timedelta(days=days_ago),
            )
        )
    # Recent unusual dining spike (3.5x average)
    db.add(
        Transaction(
            id=uuid.uuid4(),
            user_id=profile.user_id,
            account_id=account.id,
            amount=Decimal("3500.00"),
            type="expense",
            category="Dining",
            merchant="Grand Bistro",
            status="posted",
            transaction_date=today - timedelta(days=2),
        )
    )
    # Recent income for weekly digest
    db.add(
        Transaction(
            id=uuid.uuid4(),
            user_id=profile.user_id,
            account_id=account.id,
            amount=Decimal("50000.00"),
            type="income",
            category="Salary",
            status="posted",
            transaction_date=today - timedelta(days=3),
        )
    )
    # Stale asset
    db.add(
        Asset(
            id=uuid.uuid4(),
            user_id=profile.user_id,
            name="Gold Coins",
            asset_class="gold",
            current_value=Decimal("120000.00"),
            priced_at=datetime.now(timezone.utc) - timedelta(days=14),
        )
    )
    # Active loan
    db.add(
        Liability(
            id=uuid.uuid4(),
            user_id=profile.user_id,
            name="Car Loan",
            liability_type="auto_loan",
            outstanding_amount=Decimal("250000.00"),
            original_amount=Decimal("400000.00"),
            interest_rate=Decimal("9.50"),
        )
    )
    db.commit()

    quests = generate_actionable_habit_quests(db, profile.user_id, as_of=today)
    quest_types = {q["quest_type"] for q in quests}
    assert "categorize_transactions" in quest_types
    assert "check_asset_valuation" in quest_types
    assert "update_loan_balance" in quest_types
    assert "complete_monthly_review" in quest_types

    alerts = detect_unusual_spend_alerts(db, profile.user_id, as_of=today)
    assert len(alerts) == 1
    assert alerts[0]["category"] == "Dining"
    assert alerts[0]["multiplier"] == 3.5
    assert alerts[0]["severity"] == "high"

    digest = build_weekly_digest(db, profile.user_id, as_of=today)
    assert digest["income_total"] == 50000.0
    assert digest["expense_total"] >= 3500.0
    assert len(digest["unusual_spend_alerts"]) == 1
    assert len(digest["actionable_quests"]) >= 4
    assert digest["highlights"]
