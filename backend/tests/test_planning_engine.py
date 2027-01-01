"""Unit & DB tests for Wave 2 financial planning engine (GUARDRAIL #4)."""

from __future__ import annotations

import uuid
from decimal import Decimal
from unittest.mock import MagicMock

import pytest
from sqlalchemy import create_engine
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.finance import Account, Asset, Goal, Liability
from app.models.planning import AllocationTarget, GoalAssetAllocation
from app.models.user import Profile
from app.services.financial_engine.allocation_service import (
    compute_allocation_drift,
    upsert_allocation_targets,
)
from app.services.financial_engine.goal_allocation_service import (
    AllocationLimitExceededError,
    AllocationValidationError,
    get_goal_allocations,
    set_goal_allocations,
)
from app.services.financial_engine.live_fire_service import (
    MODEL_VERSION,
    build_live_fire_inputs,
)
from app.services.financial_engine.loan_prepayment_service import (
    compute_emi,
    simulate_loan_prepayment,
)


@pytest.fixture
def sqlite_db():
    """In-memory SQLite session with only the tables needed for planning tests."""
    from sqlalchemy.ext.compiler import compiles
    from sqlalchemy.dialects.postgresql import UUID as PG_UUID

    @compiles(PG_UUID, "sqlite")
    def _compile_pg_uuid_sqlite(_type, _compiler, **_kw):
        return "CHAR(36)"

    engine = create_engine("sqlite:///:memory:")
    tables = [
        Profile.__table__,
        Account.__table__,
        Asset.__table__,
        Liability.__table__,
        Goal.__table__,
        GoalAssetAllocation.__table__,
        AllocationTarget.__table__,
    ]
    # Use a minimal subset to avoid unrelated PostgreSQL-only indexes on Transaction
    Base.metadata.create_all(engine, tables=tables)
    Session = sessionmaker(bind=engine)
    session = Session()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def _seed_user_asset_and_goals(db, user_id: str = "user_plan_1"):
    asset = Asset(
        id=uuid.uuid4(),
        user_id=user_id,
        name="Nifty 50 Index Fund",
        asset_class="mutual_fund",
        current_value=Decimal("1000000.00"),
        invested_value=Decimal("750000.00"),
        currency="INR",
    )
    goal_a = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        title="Home Downpayment",
        target_amount=Decimal("1500000.00"),
        current_amount=Decimal("0.00"),
        target_year=2030,
        inflation_rate=Decimal("6.00"),
        monthly_sip=Decimal("15000.00"),
    )
    goal_b = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        title="Child Education",
        target_amount=Decimal("2000000.00"),
        current_amount=Decimal("0.00"),
        target_year=2035,
        inflation_rate=Decimal("8.00"),
        monthly_sip=Decimal("10000.00"),
    )
    db.add_all([asset, goal_a, goal_b])
    db.commit()
    return asset, goal_a, goal_b


def test_goal_allocation_enforces_for_update_lock_in_sql():
    """Verify the SQL emitted by set_goal_allocations includes SELECT ... FOR UPDATE."""
    captured_sql: list[str] = []

    class FakeQuery:
        def __init__(self, model):
            self.model = model
            self._for_update = False

        def filter(self, *args, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def with_for_update(self):
            self._for_update = True
            captured_sql.append(f"FOR UPDATE on {self.model.__tablename__}")
            return self

        def first(self):
            if self.model is Goal:
                return Goal(
                    id=uuid.uuid4(),
                    user_id="u1",
                    title="Test",
                    target_amount=Decimal("100000"),
                    current_amount=Decimal("0"),
                    target_year=2030,
                    inflation_rate=Decimal("6"),
                )
            return None

        def all(self):
            if self.model is Asset:
                assert self._for_update is True, "Asset query MUST use with_for_update()"
                return [
                    Asset(
                        id=aid,
                        user_id="u1",
                        name="Asset A",
                        asset_class="equity",
                        current_value=Decimal("500000"),
                    )
                ]
            return []

        def scalar(self):
            return Decimal("0.00")

        def join(self, *args, **kwargs):
            return self

    aid = uuid.uuid4()
    fake_db = MagicMock()
    fake_db.query.side_effect = lambda *models: FakeQuery(models[0])

    set_goal_allocations(
        fake_db,
        "u1",
        uuid.uuid4(),
        [{"asset_id": aid, "allocation_pct": Decimal("40.00")}],
    )
    assert "FOR UPDATE on assets" in captured_sql


def test_goal_allocation_rejects_sum_over_100_across_goals(sqlite_db):
    """GUARDRAIL #4: SUM(allocation_pct) > 100 across two goals sharing an asset must fail."""
    asset, goal_a, goal_b = _seed_user_asset_and_goals(sqlite_db)

    summary_a = set_goal_allocations(
        sqlite_db,
        "user_plan_1",
        goal_a.id,
        [{"asset_id": asset.id, "allocation_pct": Decimal("60.00")}],
    )
    assert summary_a["allocated_value"] == Decimal("600000.00")
    assert summary_a["shortfall"] > Decimal("0.00")
    assert summary_a["required_monthly_sip"] > Decimal("0.00")

    # Trying to allocate 50% of the same asset to goal_b => 60 + 50 = 110% > 100%
    with pytest.raises(AllocationLimitExceededError, match="over-allocated"):
        set_goal_allocations(
            sqlite_db,
            "user_plan_1",
            goal_b.id,
            [{"asset_id": asset.id, "allocation_pct": Decimal("50.00")}],
        )

    # Allocating exact remaining 40% succeeds (60 + 40 = 100%)
    summary_b = set_goal_allocations(
        sqlite_db,
        "user_plan_1",
        goal_b.id,
        [{"asset_id": asset.id, "allocation_pct": Decimal("40.00")}],
    )
    assert summary_b["allocated_value"] == Decimal("400000.00")

    # Re-reading goal_a confirms it was untouched
    reread_a = get_goal_allocations(sqlite_db, "user_plan_1", goal_a.id)
    assert reread_a["allocated_value"] == Decimal("600000.00")

    # Updating goal_a down to 55% stays within 100% (55 + 40 = 95%)
    updated_a = set_goal_allocations(
        sqlite_db,
        "user_plan_1",
        goal_a.id,
        [{"asset_id": asset.id, "allocation_pct": Decimal("55.00")}],
    )
    assert updated_a["allocated_value"] == Decimal("550000.00")


def test_goal_allocation_rejects_invalid_and_duplicate_inputs(sqlite_db):
    asset, goal_a, _ = _seed_user_asset_and_goals(sqlite_db)
    with pytest.raises(AllocationValidationError, match="Duplicate"):
        set_goal_allocations(
            sqlite_db,
            "user_plan_1",
            goal_a.id,
            [
                {"asset_id": asset.id, "allocation_pct": Decimal("20")},
                {"asset_id": asset.id, "allocation_pct": Decimal("30")},
            ],
        )
    with pytest.raises(AllocationValidationError, match="> 0 and <= 100"):
        set_goal_allocations(
            sqlite_db,
            "user_plan_1",
            goal_a.id,
            [{"asset_id": asset.id, "allocation_pct": Decimal("0")}],
        )


def test_target_allocation_drift_and_concentration_warnings(sqlite_db):
    user_id = "user_drift_1"
    assets = [
        Asset(
            id=uuid.uuid4(),
            user_id=user_id,
            name="Single Large Equity",
            asset_class="equity",
            current_value=Decimal("800000.00"),
            invested_value=Decimal("600000.00"),
        ),
        Asset(
            id=uuid.uuid4(),
            user_id=user_id,
            name="Gilt Debt Fund",
            asset_class="debt",
            current_value=Decimal("200000.00"),
            invested_value=Decimal("180000.00"),
        ),
    ]
    sqlite_db.add_all(assets)
    sqlite_db.commit()

    targets = upsert_allocation_targets(
        sqlite_db,
        user_id,
        [
            {"asset_class": "equity", "target_pct": Decimal("60.00")},
            {"asset_class": "debt", "target_pct": Decimal("40.00")},
        ],
    )
    assert len(targets) == 2

    report = compute_allocation_drift(assets, targets)
    assert report["total_portfolio_value"] == Decimal("1000000.00")
    by_class = {row["asset_class"]: row for row in report["rows"]}
    assert by_class["equity"]["drift_pct"] == Decimal("20.00")
    assert by_class["debt"]["drift_pct"] == Decimal("-20.00")

    scopes = {w["scope"] for w in report["concentration_warnings"]}
    assert "asset_class" in scopes
    assert "holding" in scopes
    assert len(report["rebalancing_scenarios"]) == 2

    with pytest.raises(ValueError, match="exceed 100%"):
        upsert_allocation_targets(
            sqlite_db,
            user_id,
            [
                {"asset_class": "equity", "target_pct": Decimal("70")},
                {"asset_class": "debt", "target_pct": Decimal("50")},
            ],
        )


def test_loan_prepayment_reduce_tenure_vs_reduce_emi_and_foreclosure_fee():
    base_emi = compute_emi(Decimal("1000000"), Decimal("10"), 120)
    assert base_emi == Decimal("13215.07")

    tenure_res = simulate_loan_prepayment(
        principal=Decimal("1000000"),
        annual_rate_pct=Decimal("10"),
        tenure_months=120,
        one_time_prepayment=Decimal("200000"),
        one_time_month=12,
        extra_monthly_payment=Decimal("2000"),
        mode="reduce_tenure",
        foreclosure_fee_pct=Decimal("2"),
    )
    emi_res = simulate_loan_prepayment(
        principal=Decimal("1000000"),
        annual_rate_pct=Decimal("10"),
        tenure_months=120,
        one_time_prepayment=Decimal("200000"),
        one_time_month=12,
        mode="reduce_emi",
        foreclosure_fee_pct=Decimal("2"),
    )

    assert tenure_res["one_time_prepayment"]["months_saved"] > 0
    assert tenure_res["one_time_prepayment"]["interest_saved"] > Decimal("0")
    assert tenure_res["one_time_prepayment"]["foreclosure_charges"] == Decimal("4000.00")
    assert tenure_res["extra_monthly_payment"]["interest_saved"] > Decimal("0")
    assert tenure_res["early_closure"]["foreclosure_charges"] == Decimal("20000.00")

    # reduce_emi keeps tenure near original while lowering monthly EMI
    assert emi_res["one_time_prepayment"]["monthly_emi"] < base_emi
    assert emi_res["one_time_prepayment"]["interest_saved"] > Decimal("0")


def test_build_live_fire_inputs_reads_real_data(sqlite_db):
    user_id = "user_fire_1"
    sqlite_db.add(
        Profile(
            user_id=user_id,
            email="fire@test.local",
            name="FIRE Tester",
            dob="1994-01-01",
            monthly_take_home=Decimal("150000.00"),
            planned_retirement_age=50,
            onboarding_completed=True,
            token_version=1,
        )
    )
    sqlite_db.add(
        Account(
            id=uuid.uuid4(),
            user_id=user_id,
            name="Savings",
            type="bank",
            balance=Decimal("200000.00"),
            is_active=True,
            currency="INR",
        )
    )
    sqlite_db.add(
        Asset(
            id=uuid.uuid4(),
            user_id=user_id,
            name="Flexi Cap MF",
            asset_class="mutual_fund",
            current_value=Decimal("1500000.00"),
            invested_value=Decimal("1000000.00"),
            currency="INR",
        )
    )
    sqlite_db.add(
        Liability(
            id=uuid.uuid4(),
            user_id=user_id,
            name="Home Loan",
            liability_type="home_loan",
            outstanding_amount=Decimal("2500000.00"),
            original_amount=Decimal("3000000.00"),
            interest_rate=Decimal("8.50"),
            emi_amount=Decimal("25000.00"),
            tenure_months=180,
            currency="INR",
        )
    )
    sqlite_db.add(
        Goal(
            id=uuid.uuid4(),
            user_id=user_id,
            title="Retirement",
            target_amount=Decimal("50000000.00"),
            current_amount=Decimal("1500000.00"),
            target_year=2044,
            inflation_rate=Decimal("6.00"),
            monthly_sip=Decimal("40000.00"),
        )
    )
    sqlite_db.commit()

    # Patch load_user_financial_inputs to avoid querying Transaction table on SQLite
    from app.services.financial_engine import live_fire_service

    orig_loader = live_fire_service.load_user_financial_inputs
    live_fire_service.load_user_financial_inputs = lambda _db, _uid: {
        "current_age": 32,
        "retire_age": 50,
        "monthly_inflows": 150000.0,
        "monthly_outflows": 60000.0,
        "monthly_surplus": 90000.0,
        "liquid_assets": 200000.0,
    }
    try:
        data = build_live_fire_inputs(sqlite_db, user_id)
    finally:
        live_fire_service.load_user_financial_inputs = orig_loader

    assert data["model_version"] == MODEL_VERSION
    assert data["current_portfolio_value"] == 1700000.0
    assert data["monthly_investment"] == 40000.0
    assert data["total_liabilities"] == 2500000.0
    assert data["monthly_emi_total"] == 25000.0
    assert data["allocation_pct"] == {"mutual_fund": 100.0}
    assert len(data["loans"]) == 1
