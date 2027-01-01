"""Unit tests for the net worth snapshot engine."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.finance import Account, Asset, Liability, NetWorthSnapshot, Transaction
from app.services.snapshots import (
    capture_scheduled_snapshots,
    capture_user_snapshot,
    compute_snapshot_deltas,
    get_snapshot_series,
)


@pytest.fixture()
def sqlite_db():
    engine = create_engine("sqlite:///:memory:")
    tables = [
        Account.__table__,
        Asset.__table__,
        Liability.__table__,
        Transaction.__table__,
        NetWorthSnapshot.__table__,
    ]
    # Remove postgres-specific partial index before SQLite DDL creation.
    original_indexes = set(Transaction.__table__.indexes)
    pg_indexes = {idx for idx in original_indexes if idx.name == "uq_transactions_user_idempotency_key"}
    Transaction.__table__.indexes.difference_update(pg_indexes)
    try:
        Base.metadata.create_all(engine, tables=tables)
    finally:
        Transaction.__table__.indexes.update(pg_indexes)

    Session = sessionmaker(bind=engine)
    session = Session()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_deposit_does_not_inflate_market_movement(sqlite_db):
    user_id = "user_contrib_1"
    bank = Account(user_id=user_id, name="HDFC Bank", type="bank", balance=Decimal("100000.00"))
    mf = Asset(
        user_id=user_id,
        name="Nifty 50 Index",
        asset_class="Mutual Funds",
        current_value=Decimal("200000.00"),
    )
    home = Asset(
        user_id=user_id,
        name="Flat",
        asset_class="Real Estate",
        current_value=Decimal("500000.00"),
    )
    loan = Liability(
        user_id=user_id,
        name="Home Loan",
        liability_type="home_loan",
        outstanding_amount=Decimal("200000.00"),
    )
    sqlite_db.add_all([bank, mf, home, loan])
    sqlite_db.commit()

    # Baseline snapshot on Jan 1: NW = 100k + 200k + 500k - 200k = 600,000
    snap1 = capture_user_snapshot(sqlite_db, user_id, snapshot_type="daily", as_of=date(2027, 1, 1))
    assert snap1.cash_bank == Decimal("100000.00")
    assert snap1.investments == Decimal("200000.00")
    assert snap1.real_estate == Decimal("500000.00")
    assert snap1.loan_balances == Decimal("200000.00")
    assert snap1.net_worth == Decimal("600000.00")
    assert snap1.net_contributions == Decimal("0.00")
    assert snap1.market_movement == Decimal("0.00")

    alloc = json.loads(snap1.allocation_json)
    assert alloc["buckets"]["cash_bank"] == 12.5
    assert alloc["buckets"]["investments"] == 25.0
    assert alloc["buckets"]["real_estate"] == 62.5

    # New ₹50,000 deposit with zero price change
    mf.current_value = Decimal("250000.00")
    sqlite_db.add(
        Transaction(
            user_id=user_id,
            account_id=bank.id,
            amount=Decimal("50000.00"),
            type="income",
            transaction_nature="INVESTMENT_TRANSACTION",
            category="Investment",
            transaction_date=date(2027, 1, 2),
        )
    )
    sqlite_db.commit()

    snap2 = capture_user_snapshot(sqlite_db, user_id, snapshot_type="daily", as_of=date(2027, 1, 2))
    assert snap2.net_worth == Decimal("650000.00")
    assert snap2.net_contributions == Decimal("50000.00")
    assert snap2.market_movement == Decimal("0.00")


def test_separates_deposit_and_market_gain_and_excludes_internal_transfer(sqlite_db):
    user_id = "user_contrib_2"
    bank = Account(user_id=user_id, name="ICICI", type="bank", balance=Decimal("100000.00"))
    mf = Asset(
        user_id=user_id,
        name="Equity Fund",
        asset_class="Equity Mutual Fund",
        current_value=Decimal("100000.00"),
    )
    sqlite_db.add_all([bank, mf])
    sqlite_db.commit()

    capture_user_snapshot(sqlite_db, user_id, snapshot_type="daily", as_of=date(2027, 1, 1))

    # ₹50,000 fresh deposit + ₹12,500 genuine appreciation + ₹25,000 internal transfer (ignored)
    mf.current_value = Decimal("162500.00")
    sqlite_db.add_all(
        [
            Transaction(
                user_id=user_id,
                account_id=bank.id,
                amount=Decimal("50000.00"),
                type="income",
                transaction_nature="INVESTMENT_TRANSACTION",
                category="SIP",
                transaction_date=date(2027, 1, 5),
            ),
            Transaction(
                user_id=user_id,
                account_id=bank.id,
                amount=Decimal("25000.00"),
                type="income",
                transaction_nature="INTERNAL_TRANSFER",
                category="Transfer",
                transaction_date=date(2027, 1, 5),
            ),
        ]
    )
    sqlite_db.commit()

    snap2 = capture_user_snapshot(sqlite_db, user_id, snapshot_type="daily", as_of=date(2027, 1, 5))
    assert snap2.net_worth == Decimal("262500.00")
    assert snap2.net_contributions == Decimal("50000.00")
    assert snap2.market_movement == Decimal("12500.00")


def test_mom_and_yoy_deltas_and_series_ordering(sqlite_db):
    user_id = "user_deltas"
    sqlite_db.add_all(
        [
            NetWorthSnapshot(
                user_id=user_id,
                snapshot_date=date(2026, 1, 1),
                snapshot_type="daily",
                total_assets=Decimal("500000.00"),
                total_liabilities=Decimal("0.00"),
                net_worth=Decimal("500000.00"),
                net_contributions=Decimal("0.00"),
                market_movement=Decimal("0.00"),
            ),
            NetWorthSnapshot(
                user_id=user_id,
                snapshot_date=date(2026, 12, 1),
                snapshot_type="daily",
                total_assets=Decimal("700000.00"),
                total_liabilities=Decimal("0.00"),
                net_worth=Decimal("700000.00"),
                net_contributions=Decimal("150000.00"),
                market_movement=Decimal("50000.00"),
            ),
            NetWorthSnapshot(
                user_id=user_id,
                snapshot_date=date(2027, 1, 1),
                snapshot_type="daily",
                total_assets=Decimal("770000.00"),
                total_liabilities=Decimal("0.00"),
                net_worth=Decimal("770000.00"),
                net_contributions=Decimal("50000.00"),
                market_movement=Decimal("20000.00"),
            ),
        ]
    )
    sqlite_db.commit()

    series = get_snapshot_series(sqlite_db, user_id, limit=2)
    assert [row["snapshot_date"] for row in series] == ["2026-12-01", "2027-01-01"]

    deltas = compute_snapshot_deltas(sqlite_db, user_id)
    assert deltas["latest_net_worth"] == 770000.0

    mom = deltas["mom"]
    assert mom["baseline_date"] == "2026-12-01"
    assert mom["net_worth_delta"] == 70000.0
    assert mom["net_contributions"] == 50000.0
    assert mom["market_movement"] == 20000.0
    assert mom["delta_pct"] == 10.0

    yoy = deltas["yoy"]
    assert yoy["baseline_date"] == "2026-01-01"
    assert yoy["net_worth_delta"] == 270000.0
    assert yoy["net_contributions"] == 200000.0
    assert yoy["market_movement"] == 70000.0
    assert yoy["delta_pct"] == 54.0


def test_scheduled_capture_idempotent_daily_and_month_end(sqlite_db):
    user_id = "user_sched"
    sqlite_db.add(Account(user_id=user_id, name="SBI", type="bank", balance=Decimal("42000.00")))
    sqlite_db.commit()

    # Non-month-end date -> daily
    res1 = capture_scheduled_snapshots(sqlite_db, as_of=date(2027, 1, 15))
    res2 = capture_scheduled_snapshots(sqlite_db, as_of=date(2027, 1, 15))
    assert res1["snapshot_type"] == "daily"
    assert res1["users_captured"] == 1
    assert res2["users_captured"] == 1

    # Month-end date -> month_end
    res3 = capture_scheduled_snapshots(sqlite_db, as_of=date(2027, 1, 31))
    res4 = capture_scheduled_snapshots(sqlite_db, as_of=date(2027, 1, 31))
    assert res3["snapshot_type"] == "month_end"
    assert res4["snapshot_type"] == "month_end"

    rows = (
        sqlite_db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user_id)
        .order_by(NetWorthSnapshot.snapshot_date.asc())
        .all()
    )
    assert len(rows) == 2
    assert (rows[0].snapshot_date, rows[0].snapshot_type) == (date(2027, 1, 15), "daily")
    assert (rows[1].snapshot_date, rows[1].snapshot_type) == (date(2027, 1, 31), "month_end")
