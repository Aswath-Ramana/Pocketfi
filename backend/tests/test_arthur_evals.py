"""Curated financial accuracy & grounding eval suite for Arthur AI."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import create_access_token
from app.models.billing import UserEntitlement
from app.models.finance import (
    Account,
    Asset,
    Budget,
    Goal,
    Liability,
    NetWorthSnapshot,
    Notification,
    Transaction,
)
from app.models.user import Profile, UserSubscription
from app.services.arthur import (
    SEBI_REFUSAL,
    TOOL_REGISTRY,
    build_audit_record,
    build_periodic_review,
    classify_intent,
    enforce_grounding_policy,
    execute_tools,
    prepare_arthur_pipeline,
    route_model,
    validate_facts,
    verify_numbers_grounded,
)
from main import app


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


@pytest.fixture
def eval_db():
    """Isolated in-memory SQLite DB so Arthur evals run without shared Postgres schema drift."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    tables = [
        Profile.__table__,
        UserEntitlement.__table__,
        UserSubscription.__table__,
        Account.__table__,
        Transaction.__table__,
        Asset.__table__,
        Liability.__table__,
        Goal.__table__,
        Budget.__table__,
        NetWorthSnapshot.__table__,
        Notification.__table__,
    ]
    # Remove PostgreSQL-specific partial index predicate for SQLite DDL compatibility
    orig_indexes = list(Transaction.__table__.indexes)
    tx_sqlite_indexes = set()
    for idx in orig_indexes:
        if "postgresql_where" not in idx.dialect_options.get("postgresql", {}):
            tx_sqlite_indexes.add(idx)
    Base.metadata.create_all(bind=engine, tables=[t for t in tables if t is not Transaction.__table__])
    saved_indexes = set(Transaction.__table__.indexes)
    Transaction.__table__.indexes.clear()
    Transaction.__table__.indexes.update(
        idx for idx in saved_indexes if not idx.name.startswith("uq_transactions_user_idempotency")
    )
    try:
        Transaction.__table__.create(bind=engine)
    finally:
        Transaction.__table__.indexes.clear()
        Transaction.__table__.indexes.update(saved_indexes)

    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def eval_client(eval_db: Session):
    def _override():
        yield eval_db

    app.dependency_overrides[get_db] = _override
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


def _auth_headers_for(profile: Profile) -> dict[str, str]:
    token = create_access_token(
        data={
            "sub": profile.user_id,
            "email": profile.email,
            "is_admin": False,
            "tv": int(profile.token_version or 1),
        }
    )
    return {"Authorization": f"Bearer {token}"}


def _seed_arthur_user(db: Session) -> Profile:
    """Seed a deterministic single-user financial dataset for eval assertions."""
    uid = f"arthur_eval_{uuid.uuid4().hex[:10]}"
    profile = Profile(
        user_id=uid,
        email=f"{uid}@pocketfi.test",
        name="Arthur Eval User",
        type="personal",
        onboarding_completed=True,
        token_version=1,
        monthly_take_home=Decimal("150000.00"),
        dob="1994-05-15",
        planned_retirement_age=55,
        currency="INR",
    )
    db.add(profile)
    db.flush()

    bank = Account(
        user_id=uid,
        name="Primary Bank",
        type="bank",
        balance=Decimal("300000.00"),
        currency="INR",
        is_active=True,
    )
    db.add(bank)
    db.flush()

    # Assets: invested 500,000, current 620,000 (+24.00%), one stale
    db.add(
        Asset(
            user_id=uid,
            name="Index Fund",
            asset_class="mutual_fund",
            invested_value=Decimal("400000.00"),
            current_value=Decimal("500000.00"),
            currency="INR",
            price_status="fresh",
        )
    )
    db.add(
        Asset(
            user_id=uid,
            name="Gold ETF",
            asset_class="gold",
            invested_value=Decimal("100000.00"),
            current_value=Decimal("120000.00"),
            currency="INR",
            price_status="stale",
        )
    )

    # Liability: 200,000 outstanding out of 500,000 original, 10% rate, 12,000 EMI
    db.add(
        Liability(
            user_id=uid,
            name="Car Loan",
            liability_type="car_loan",
            original_amount=Decimal("500000.00"),
            outstanding_amount=Decimal("200000.00"),
            interest_rate=Decimal("10.00"),
            emi_amount=Decimal("12000.00"),
            currency="INR",
        )
    )

    # Goals
    db.add(
        Goal(
            user_id=uid,
            title="House Downpayment",
            target_amount=Decimal("2000000.00"),
            current_amount=Decimal("500000.00"),
            target_year=date.today().year + 5,
            monthly_sip=Decimal("25000.00"),
        )
    )

    # Budgets
    db.add(Budget(user_id=uid, category="Food & Dining", allocated_amount=Decimal("20000.00")))
    db.add(Budget(user_id=uid, category="Rent", allocated_amount=Decimal("30000.00")))

    today = date.today()
    # Current window income & expenses
    db.add(
        Transaction(
            user_id=uid,
            account_id=bank.id,
            amount=Decimal("150000.00"),
            type="income",
            transaction_nature="INCOME",
            category="Salary",
            transaction_date=today,
            status="posted",
        )
    )
    db.add(
        Transaction(
            user_id=uid,
            account_id=bank.id,
            amount=Decimal("15000.00"),
            type="expense",
            transaction_nature="EXPENSE",
            category="Food & Dining",
            transaction_date=today,
            status="posted",
        )
    )
    db.add(
        Transaction(
            user_id=uid,
            account_id=bank.id,
            amount=Decimal("30000.00"),
            type="expense",
            transaction_nature="EXPENSE",
            category="Rent",
            transaction_date=today - timedelta(days=2),
            status="posted",
        )
    )
    # Uncategorized transaction for alerts_summary
    db.add(
        Transaction(
            user_id=uid,
            account_id=bank.id,
            amount=Decimal("2500.00"),
            type="expense",
            transaction_nature="EXPENSE",
            category="Uncategorized",
            transaction_date=today - timedelta(days=3),
            status="posted",
        )
    )
    # Prior month expense for delta calculation (clearly outside 7-day weekly window)
    prev_month_day = today.replace(day=1) - timedelta(days=15)
    db.add(
        Transaction(
            user_id=uid,
            account_id=bank.id,
            amount=Decimal("20000.00"),
            type="expense",
            transaction_nature="EXPENSE",
            category="Food & Dining",
            transaction_date=prev_month_day,
            status="posted",
        )
    )

    db.add(
        Notification(
            user_id=uid,
            title="Duplicate check",
            message="Please review",
            type="duplicate_review",
            status="pending",
        )
    )

    db.commit()
    db.refresh(profile)
    return profile


def test_all_eight_read_only_tools_registered_and_deterministic(eval_db: Session):
    db = eval_db
    expected_tools = {
        "overview_summary",
        "spending_analysis",
        "portfolio_summary",
        "debt_summary",
        "fire_summary",
        "goal_summary",
        "cashflow_summary",
        "alerts_summary",
    }
    assert expected_tools.issubset(set(TOOL_REGISTRY.keys()))

    profile = _seed_arthur_user(db)
    results = execute_tools(db, profile.user_id, list(expected_tools))
    assert set(results.keys()) == expected_tools

    # 1. overview_summary
    ov = results["overview_summary"]
    assert ov["total_assets"] == pytest.approx(920000.0, abs=0.01)  # 300k bank + 620k assets
    assert ov["total_liabilities"] == pytest.approx(200000.0, abs=0.01)
    assert ov["net_worth"] == pytest.approx(720000.0, abs=0.01)
    assert ov["liquid_assets"] == pytest.approx(300000.0, abs=0.01)
    assert ov["monthly_inflows"] == pytest.approx(150000.0, abs=0.01)
    assert ov["monthly_outflows"] == pytest.approx(50000.0, abs=0.01)
    assert ov["monthly_surplus"] == pytest.approx(100000.0, abs=0.01)
    assert ov["savings_rate_pct"] == pytest.approx(66.67, abs=0.02)

    # 2. spending_analysis (30-day rolling window includes the prior-month Dec expense 15d ago)
    sp = results["spending_analysis"]
    assert sp["total_expenses"] == pytest.approx(67500.0, abs=0.01)
    assert sp["transaction_count"] == 4
    assert sp["total_budgeted"] == pytest.approx(50000.0, abs=0.01)
    assert sp["top_categories"][0]["category"] == "Food & Dining"

    # 3. portfolio_summary
    pf = results["portfolio_summary"]
    assert pf["holdings_count"] == 2
    assert pf["total_invested"] == pytest.approx(500000.0, abs=0.01)
    assert pf["total_current_value"] == pytest.approx(620000.0, abs=0.01)
    assert pf["unrealized_gain_loss"] == pytest.approx(120000.0, abs=0.01)
    assert pf["return_pct"] == pytest.approx(24.0, abs=0.01)
    assert pf["stale_price_count"] == 1

    # 4. debt_summary
    dt = results["debt_summary"]
    assert dt["liability_count"] == 1
    assert dt["total_outstanding"] == pytest.approx(200000.0, abs=0.01)
    assert dt["total_monthly_emi"] == pytest.approx(12000.0, abs=0.01)
    assert dt["weighted_avg_interest_rate_pct"] == pytest.approx(10.0, abs=0.01)
    assert dt["repayment_progress_pct"] == pytest.approx(60.0, abs=0.01)

    # 5. fire_summary
    fr = results["fire_summary"]
    assert fr["fire_number"] > 0
    assert fr["lean_fire_number"] < fr["fat_fire_number"]
    assert fr["current_portfolio_value"] == pytest.approx(720000.0, abs=0.01)

    # 6. goal_summary
    gl = results["goal_summary"]
    assert gl["goal_count"] == 1
    assert gl["total_target_amount"] == pytest.approx(2000000.0, abs=0.01)
    assert gl["total_saved_amount"] == pytest.approx(500000.0, abs=0.01)
    assert gl["overall_progress_pct"] == pytest.approx(25.0, abs=0.01)
    assert gl["total_monthly_sip"] == pytest.approx(25000.0, abs=0.01)

    # 7. cashflow_summary (30-day rolling window)
    cf = results["cashflow_summary"]
    assert cf["total_income"] == pytest.approx(150000.0, abs=0.01)
    assert cf["total_expenses"] == pytest.approx(67500.0, abs=0.01)
    assert cf["net_cash_flow"] == pytest.approx(82500.0, abs=0.01)

    # 8. alerts_summary
    al = results["alerts_summary"]
    assert al["uncategorized_count"] == 1
    assert al["pending_notifications"] == 1
    assert al["stale_asset_count"] == 1
    assert al["total_alerts"] >= 3


def test_periodic_reviews_daily_weekly_monthly_and_api(eval_db: Session, eval_client):
    db = eval_db
    api_client = eval_client
    profile = _seed_arthur_user(db)
    as_of = date.today()

    daily = build_periodic_review(db, profile.user_id, period="daily", as_of=as_of)
    assert daily["period"] == "daily"
    assert daily["deterministic"] is True
    assert daily["metrics"]["income"] == pytest.approx(150000.0, abs=0.01)
    assert daily["metrics"]["expenses"] == pytest.approx(15000.0, abs=0.01)
    assert daily["metrics"]["net_cash_flow"] == pytest.approx(135000.0, abs=0.01)
    assert len(daily["validated_facts"]) >= 5

    weekly = build_periodic_review(db, profile.user_id, period="weekly", as_of=as_of)
    assert weekly["period"] == "weekly"
    assert weekly["metrics"]["expenses"] == pytest.approx(47500.0, abs=0.01)
    assert weekly["metrics"]["net_cash_flow"] == pytest.approx(102500.0, abs=0.01)

    monthly = build_periodic_review(db, profile.user_id, period="monthly", as_of=as_of)
    assert monthly["period"] == "monthly"
    assert monthly["metrics"]["income"] == pytest.approx(150000.0, abs=0.01)
    assert monthly["deltas"]["expenses_delta"] is not None

    with pytest.raises(ValueError):
        build_periodic_review(db, profile.user_id, period="yearly")

    headers = _auth_headers_for(profile)
    resp = api_client.get("/api/v1/ai/review?period=weekly", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["period"] == "weekly"
    assert body["deterministic"] is True

    bad = api_client.get("/api/v1/ai/review?period=yearly", headers=headers)
    assert bad.status_code == 422


def test_model_routing_and_token_budgeting(eval_db: Session):
    db = eval_db
    # Routine query -> fast route
    routine_intent = classify_intent("What is my spending this month?")
    assert routine_intent["complexity"] == "routine"
    routine_route = route_model(
        routine_intent,
        {"tools_executed": ["spending_analysis", "cashflow_summary"], "facts": {}},
    )
    assert routine_route["route_tier"] == "fast"
    assert routine_route["task"] == "quick"
    assert routine_route["within_budget"] is True

    # Complex FIRE query -> reasoning route
    complex_intent = classify_intent("Plan my FIRE retirement corpus and compare debt prepayment options")
    assert complex_intent["complexity"] == "complex"
    complex_route = route_model(
        complex_intent,
        {"tools_executed": ["fire_summary", "overview_summary", "debt_summary"], "facts": {"fire": 123456}},
    )
    assert complex_route["route_tier"] == "reasoning"
    assert complex_route["task"] == "complex_explanation"
    assert complex_route["max_tokens"] > routine_route["max_tokens"]

    # Tight token budget triggers within_budget=False
    tight_route = route_model(
        complex_intent,
        {"tools_executed": ["fire_summary"], "facts": {"blob": "x" * 4000}},
        token_budget=500,
    )
    assert tight_route["within_budget"] is False

    # Full pre-LLM pipeline + audit record determinism
    profile = _seed_arthur_user(db)
    prep = prepare_arthur_pipeline(db, profile.user_id, "Show my net worth overview")
    val_again = validate_facts(prep["fact_pack"])
    assert prep["validation"]["fact_pack_hash"] == val_again["fact_pack_hash"]

    audit = build_audit_record(
        user_id=profile.user_id,
        pipeline_meta=prep,
        provider="groq",
        model="test-model",
        prompt_tokens=100,
        completion_tokens=50,
    )
    assert audit["meta"]["fact_pack_hash"] == prep["validation"]["fact_pack_hash"]
    assert audit["meta"]["route_tier"] == "fast"


def test_numeric_grounding_policy_passes_real_and_catches_hallucinations():
    fact_pack = {
        "overview_summary": {
            "net_worth": 720000.0,
            "monthly_inflows": 150000.0,
            "monthly_outflows": 50000.0,
            "monthly_surplus": 100000.0,
            "savings_rate_pct": 66.67,
            "health_score": 82,
        }
    }

    # Grounded prose with Indian formatting & rounded percentage passes
    grounded_prose = (
        "Your net worth is ₹7,20,000 with monthly income of ₹1,50,000 and expenses of ₹50,000. "
        "That leaves a surplus of ₹1 lakh and a savings rate of 66.7% (score 82/100)."
    )
    ok = verify_numbers_grounded(grounded_prose, fact_pack)
    assert ok["grounded"] is True
    assert ok["ungrounded_numbers"] == []
    assert ok["policy_violations"] == []

    # Hallucinated figure is caught and flagged / rejected
    hallucinated_prose = (
        "Your net worth is ₹9,85,432 and your monthly surplus is ₹2,45,000."
    )
    bad = verify_numbers_grounded(hallucinated_prose, fact_pack)
    assert bad["grounded"] is False
    assert "ungrounded_numbers" in bad["policy_violations"]
    assert len(bad["ungrounded_numbers"]) >= 2

    flagged = enforce_grounding_policy(hallucinated_prose, fact_pack, mode="flag")
    assert "could not be verified" in flagged["sanitized_text"]

    rejected = enforce_grounding_policy(hallucinated_prose, fact_pack, mode="reject")
    assert "Unverified figure(s) blocked" in rejected["sanitized_text"]
    assert "9,85,432" not in rejected["sanitized_text"] or "blocked" in rejected["sanitized_text"]

    # SEBI allocation violation is refused
    sebi_violation = enforce_grounding_policy(
        "You should allocate 70% in equity and 30% in debt.",
        fact_pack,
        mode="reject",
    )
    assert "sebi_restricted_advice" in sebi_violation["policy_violations"]
    assert sebi_violation["sanitized_text"] == SEBI_REFUSAL
