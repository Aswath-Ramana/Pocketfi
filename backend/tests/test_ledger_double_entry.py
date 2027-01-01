"""Double-entry balance conservation, Decimal precision, and update/delete reversal tests."""

from __future__ import annotations

from decimal import Decimal

from app.models.finance import Account, Transaction
from tests.conftest import auth_headers_for, create_test_profile


def _create_account(api_client, headers: dict[str, str], name: str, opening_balance: str) -> dict:
    res = api_client.post(
        "/api/v1/accounts",
        json={
            "name": name,
            "type": "bank",
            "balance": opening_balance,
            "opening_balance": opening_balance,
            "currency": "INR",
        },
        headers=headers,
    )
    assert res.status_code in (200, 201), res.text
    return res.json()


def _account_balance(db, account_id: str) -> Decimal:
    db.expire_all()
    acc = db.query(Account).filter(Account.id == account_id).first()
    assert acc is not None
    return Decimal(str(acc.balance)).quantize(Decimal("0.01"))


def test_transfer_conserves_total_balance_with_decimal_precision(db, api_client):
    """Transfers must debit source and credit destination equally without binary float drift."""
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)

    checking = _create_account(api_client, headers, "Checking", "1000.10")
    savings = _create_account(api_client, headers, "Savings", "200.20")
    initial_total = _account_balance(db, checking["id"]) + _account_balance(db, savings["id"])
    assert initial_total == Decimal("1200.30")

    res = api_client.post(
        "/api/v1/ledger/transactions",
        json={
            "account_id": checking["id"],
            "to_account_id": savings["id"],
            "amount": "333.33",
            "type": "transfer",
            "category": "Transfer",
            "transaction_date": "2026-10-15",
        },
        headers=headers,
    )
    assert res.status_code in (200, 201), res.text
    tx_id = res.json()["id"]

    assert _account_balance(db, checking["id"]) == Decimal("666.77")
    assert _account_balance(db, savings["id"]) == Decimal("533.53")
    assert _account_balance(db, checking["id"]) + _account_balance(db, savings["id"]) == initial_total

    # Update transfer amount: must reverse prior legs and apply new legs cleanly
    upd = api_client.put(
        f"/api/v1/ledger/transactions/{tx_id}",
        json={"amount": "100.05"},
        headers=headers,
    )
    assert upd.status_code == 200, upd.text
    assert _account_balance(db, checking["id"]) == Decimal("900.05")
    assert _account_balance(db, savings["id"]) == Decimal("300.25")
    assert _account_balance(db, checking["id"]) + _account_balance(db, savings["id"]) == initial_total

    # Delete transfer: must restore exact opening balances
    dele = api_client.delete(f"/api/v1/ledger/transactions/{tx_id}", headers=headers)
    assert dele.status_code in (200, 204), dele.text
    assert _account_balance(db, checking["id"]) == Decimal("1000.10")
    assert _account_balance(db, savings["id"]) == Decimal("200.20")


def test_income_expense_type_flip_and_account_reassignment(db, api_client):
    """Mutating transaction type or account_id must reverse old account delta and apply new delta."""
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)

    acc_a = _create_account(api_client, headers, "HDFC", "500.00")
    acc_b = _create_account(api_client, headers, "ICICI", "500.00")

    res = api_client.post(
        "/api/v1/ledger/transactions",
        json={
            "account_id": acc_a["id"],
            "amount": "125.50",
            "type": "expense",
            "category": "Food & Dining",
            "transaction_date": "2026-10-16",
        },
        headers=headers,
    )
    assert res.status_code in (200, 201), res.text
    tx_id = res.json()["id"]
    assert _account_balance(db, acc_a["id"]) == Decimal("374.50")

    # Flip expense on acc_a -> income on acc_b
    upd = api_client.put(
        f"/api/v1/ledger/transactions/{tx_id}",
        json={"type": "income", "account_id": acc_b["id"], "amount": "200.25"},
        headers=headers,
    )
    assert upd.status_code == 200, upd.text
    assert _account_balance(db, acc_a["id"]) == Decimal("500.00")
    assert _account_balance(db, acc_b["id"]) == Decimal("700.25")

    # Delete restores acc_b
    dele = api_client.delete(f"/api/v1/ledger/transactions/{tx_id}", headers=headers)
    assert dele.status_code in (200, 204), dele.text
    assert _account_balance(db, acc_b["id"]) == Decimal("500.00")


def test_ledger_update_rejects_invalid_transaction_date_with_422(db, api_client):
    """Regression test for P0-2: invalid transaction_date must raise 422 rather than silently no-op."""
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)
    acc = _create_account(api_client, headers, "Primary", "1000.00")

    res = api_client.post(
        "/api/v1/ledger/transactions",
        json={
            "account_id": acc["id"],
            "amount": "50.00",
            "type": "expense",
            "category": "General",
            "transaction_date": "2026-10-10",
        },
        headers=headers,
    )
    assert res.status_code in (200, 201), res.text
    tx_id = res.json()["id"]

    bad = api_client.put(
        f"/api/v1/ledger/transactions/{tx_id}",
        json={"transaction_date": "not-a-valid-date"},
        headers=headers,
    )
    assert bad.status_code == 422

    db.expire_all()
    stored = db.query(Transaction).filter(Transaction.id == tx_id).first()
    assert str(stored.transaction_date) == "2026-10-10"
