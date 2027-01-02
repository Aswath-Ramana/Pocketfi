import calendar
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any, Dict, Optional

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.finance import Account, Asset, Transaction
from app.models.user import Profile
from app.schemas.finance import TransactionCreate, TransactionResponse
from app.services.account_holdings_service import ensure_asset_for_account
from app.services.cash_flow_rules import cash_flow_criteria
from app.services.ingestion.recategorize_stored import recategorize_stored_transactions
from app.services.ledger_audit_service import log_audit_event
from app.services.operation_service import register_applied_operation
from app.services.privacy_service import allow_raw_sms, read_preferences


def _stored_raw_sms(db: Session, user_id: str, raw_sms: str | None) -> str | None:
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    prefs = read_preferences(profile.privacy_preferences if profile else None)
    return allow_raw_sms(prefs, raw_sms)


def _resolve_ledger_range(
    period: Optional[str],
    month: int,
    year: int,
    start_date: Optional[date],
    end_date: Optional[date],
) -> tuple[Optional[date], Optional[date]]:
    today = date.today()
    if period == "all":
        return None, None
    if period == "last_30":
        return today - timedelta(days=30), today
    if period == "this_month":
        return date(today.year, today.month, 1), today
    if period == "last_month":
        first_this = date(today.year, today.month, 1)
        end = first_this - timedelta(days=1)
        return date(end.year, end.month, 1), end
    if period == "custom" and start_date and end_date:
        return start_date, end_date
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


@dataclass(frozen=True)
class _TxBalanceSnapshot:
    amount: Decimal
    type: str
    account_id: Optional[str]
    to_account_id: Optional[str]


def _require_owned_account(db: Session, user_id: str, account_id: Optional[str]):
    """Return the account UUID when it belongs to this user. Reject cross-tenant ids."""
    if account_id in (None, "", "null"):
        return None
    try:
        parsed = uuid.UUID(str(account_id))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(status_code=400, detail="Invalid account id")
    acc = db.query(Account).filter(Account.id == parsed, Account.user_id == user_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found or access denied")
    return acc.id


def _snapshot_tx_balance(tx: Transaction) -> _TxBalanceSnapshot:
    return _TxBalanceSnapshot(
        amount=Decimal(str(tx.amount or 0)).quantize(Decimal("0.01")),
        type=tx.type or "",
        account_id=str(tx.account_id) if tx.account_id else None,
        to_account_id=str(tx.to_account_id) if tx.to_account_id else None,
    )


def _apply_balance_delta(
    db: Session,
    user_id: str,
    snapshot: _TxBalanceSnapshot,
    *,
    reverse: bool = False,
) -> None:
    """Apply (or reverse) account balance changes for a transaction snapshot."""
    sign = Decimal("-1") if reverse else Decimal("1")
    amount = snapshot.amount
    if amount <= 0:
        return

    def _adjust_account(account_id: Optional[str], delta: Decimal) -> None:
        if not account_id or delta == 0:
            return
        try:
            parsed_account_id = uuid.UUID(str(account_id))
        except (ValueError, TypeError, AttributeError):
            parsed_account_id = account_id
        acc = db.query(Account).filter(Account.id == parsed_account_id, Account.user_id == user_id).first()
        if not acc:
            return
        acc.balance = (Decimal(str(acc.balance or 0)) + sign * delta).quantize(Decimal("0.01"))
        ensure_asset_for_account(db, user_id, acc)

    if snapshot.type == "income":
        _adjust_account(snapshot.account_id, amount)
    elif snapshot.type == "expense":
        _adjust_account(snapshot.account_id, -amount)
    elif snapshot.type == "transfer":
        _adjust_account(snapshot.account_id, -amount)
        _adjust_account(snapshot.to_account_id, amount)


def _split_category_subcategory(raw_category: Optional[str], raw_subcategory: Optional[str]) -> tuple[str, Optional[str]]:
    cat = raw_category or "General"
    subcat = raw_subcategory
    if " - " in cat:
        parts = cat.split(" - ")
        cat = parts[0].strip()
        if not subcat:
            subcat = " - ".join(parts[1:]).strip()
    return cat, subcat


def _parse_tx_id(raw_id: str):
    try:
        return uuid.UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(status_code=404, detail="Transaction record not found")


def query_paginated_transactions_with_summary(
    db: Session,
    user_id: str,
    *,
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    account_id: Optional[str] = None,
    trans_type: Optional[str] = None,
    month: int,
    year: int,
    period: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    sort: str = "date_desc",
    page: int = 1,
    limit: int = 10,
) -> Dict[str, Any]:
    recategorize_stored_transactions(db, user_id)
    range_start, range_end = _resolve_ledger_range(period, month, year, start_date, end_date)
    query = db.query(Transaction).filter(Transaction.user_id == user_id)
    if range_start is not None and range_end is not None:
        query = query.filter(
            Transaction.transaction_date >= range_start,
            Transaction.transaction_date <= range_end,
        )

    if category:
        query = query.filter(Transaction.category == category)
    if subcategory:
        query = query.filter(Transaction.subcategory == subcategory)
    if account_id:
        query = query.filter(Transaction.account_id == account_id)
    if trans_type:
        query = query.filter(Transaction.type == trans_type)

    total = query.count()

    summary_filters = [Transaction.user_id == user_id]
    if range_start is not None and range_end is not None:
        summary_filters.extend([
            Transaction.transaction_date >= range_start,
            Transaction.transaction_date <= range_end,
        ])
    if category:
        summary_filters.append(Transaction.category == category)
    if subcategory:
        summary_filters.append(Transaction.subcategory == subcategory)
    if account_id:
        summary_filters.append(Transaction.account_id == account_id)

    income_sum = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0))
        .filter(*summary_filters, cash_flow_criteria("income"))
        .scalar()
    )
    expense_sum = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0))
        .filter(*summary_filters, cash_flow_criteria("expense"))
        .scalar()
    )
    total_invested_assets = (
        db.query(func.coalesce(func.sum(Asset.invested_value), 0))
        .filter(Asset.user_id == user_id)
        .scalar()
    )

    order_by = {
        "date_asc": (Transaction.transaction_date.asc(), Transaction.created_at.asc()),
        "amount_desc": (Transaction.amount.desc(), Transaction.transaction_date.desc()),
        "amount_asc": (Transaction.amount.asc(), Transaction.transaction_date.desc()),
        "merchant": (Transaction.merchant.asc(), Transaction.transaction_date.desc()),
    }.get(sort, (Transaction.transaction_date.desc(), Transaction.created_at.desc()))
    offset = (page - 1) * limit
    transactions = query.order_by(*order_by).offset(offset).limit(limit).all()

    accounts_map = {str(a.id): a.name for a in db.query(Account).filter(Account.user_id == user_id).all()}

    items = []
    for tx in transactions:
        acc_name = accounts_map.get(str(tx.account_id)) if tx.account_id else None
        to_acc_name = accounts_map.get(str(tx.to_account_id)) if tx.to_account_id else None
        cat, subcat = _split_category_subcategory(tx.category, tx.subcategory)

        items.append({
            "id": str(tx.id),
            "user_id": tx.user_id,
            "account_id": str(tx.account_id) if tx.account_id else None,
            "to_account_id": str(tx.to_account_id) if tx.to_account_id else None,
            "account_name": acc_name or "Primary Account",
            "to_account_name": to_acc_name,
            "amount": float(tx.amount),
            "type": tx.type,
            "category": cat,
            "subcategory": subcat,
            "merchant": tx.merchant or cat,
            "description": tx.description,
            "transaction_date": str(tx.transaction_date),
            "parsed_from_sms": tx.parsed_from_sms,
            "created_at": str(tx.created_at),
        })

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "items": items,
        "monthly_summary": {
            "month": month,
            "year": year,
            "start_date": str(range_start) if range_start else None,
            "end_date": str(range_end) if range_end else None,
            "total_income": float(income_sum),
            "total_expense": float(expense_sum),
            "total_invested_assets": float(total_invested_assets),
        },
    }


def create_ledger_transaction(
    db: Session,
    user_id: str,
    payload: TransactionCreate,
) -> TransactionResponse:
    owned_account_id = _require_owned_account(db, user_id, payload.account_id)
    owned_to_account_id = _require_owned_account(db, user_id, payload.to_account_id)
    cat, subcat = _split_category_subcategory(payload.category, payload.subcategory)

    tx = Transaction(
        user_id=user_id,
        account_id=owned_account_id,
        to_account_id=owned_to_account_id,
        amount=payload.amount,
        type=payload.type,
        category=cat,
        subcategory=subcat,
        merchant=payload.merchant,
        description=payload.description,
        transaction_date=payload.transaction_date or date.today(),
        parsed_from_sms=payload.parsed_from_sms,
        raw_sms=_stored_raw_sms(db, user_id, payload.raw_sms),
    )
    db.add(tx)
    _apply_balance_delta(db, user_id, _snapshot_tx_balance(tx))
    db.flush()

    operation = register_applied_operation(
        db,
        user_id=user_id,
        operation_type="transaction_create",
        entity_type="transaction",
        entity_id=tx.id,
        revert_payload={"transaction_id": str(tx.id)},
    )
    from app.services.domain_event_service import emit_domain_event

    emit_domain_event(
        db,
        user_id=user_id,
        event_type="TransactionCreated",
        payload={"transaction_id": str(tx.id), "amount": float(payload.amount), "type": payload.type},
    )
    log_audit_event(
        db=db,
        user_id=user_id,
        entity_type="transaction",
        entity_id=tx.id,
        action="create",
        actor="user",
        source="sms_sync" if payload.parsed_from_sms else "manual",
        payload={
            "amount": float(payload.amount),
            "type": payload.type,
            "category": cat,
            "subcategory": subcat,
            "account_id": str(payload.account_id) if payload.account_id else None,
            "to_account_id": str(payload.to_account_id) if payload.to_account_id else None,
            "merchant": payload.merchant,
            "transaction_date": str(payload.transaction_date or date.today()),
        },
    )
    db.commit()
    db.refresh(tx)

    from app.services.daily_activity_reminder_service import on_transaction_logged
    from app.services.cache_service import invalidate_user_caches

    on_transaction_logged(db, user_id, tx.transaction_date)
    invalidate_user_caches(user_id)

    acc_name = None
    to_acc_name = None
    if tx.account_id:
        acc = db.query(Account).filter(Account.id == tx.account_id, Account.user_id == user_id).first()
        if acc:
            acc_name = acc.name
    if tx.to_account_id:
        to_acc = db.query(Account).filter(Account.id == tx.to_account_id, Account.user_id == user_id).first()
        if to_acc:
            to_acc_name = to_acc.name

    return TransactionResponse(
        id=tx.id,
        user_id=tx.user_id,
        account_id=tx.account_id,
        to_account_id=tx.to_account_id,
        account_name=acc_name,
        to_account_name=to_acc_name,
        amount=float(tx.amount),
        type=tx.type,
        category=tx.category,
        subcategory=tx.subcategory,
        merchant=tx.merchant,
        description=tx.description,
        transaction_date=tx.transaction_date,
        parsed_from_sms=tx.parsed_from_sms,
        created_at=tx.created_at,
        operation_id=operation.id,
    )


def update_ledger_transaction(
    db: Session,
    user_id: str,
    tx_id: str,
    payload: Dict[str, Any],
) -> None:
    parsed_id = _parse_tx_id(tx_id)
    tx = db.query(Transaction).filter(Transaction.id == parsed_id, Transaction.user_id == user_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction record not found")

    old_snapshot = _snapshot_tx_balance(tx)
    old_state = {
        "amount": float(tx.amount or 0),
        "type": tx.type,
        "category": tx.category,
        "subcategory": tx.subcategory,
        "account_id": str(tx.account_id) if tx.account_id else None,
        "to_account_id": str(tx.to_account_id) if tx.to_account_id else None,
        "merchant": tx.merchant,
        "transaction_date": str(tx.transaction_date),
    }

    if "amount" in payload:
        try:
            tx.amount = Decimal(str(payload["amount"])).quantize(Decimal("0.01"))
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid decimal amount") from exc
    if "type" in payload:
        tx.type = payload["type"]
    if "category" in payload:
        cat = str(payload["category"])
        if " - " in cat:
            parts = cat.split(" - ")
            tx.category = parts[0].strip()
            if "subcategory" not in payload or not payload["subcategory"]:
                tx.subcategory = " - ".join(parts[1:]).strip()
        else:
            tx.category = cat
    if "subcategory" in payload:
        tx.subcategory = payload["subcategory"]
    if "merchant" in payload:
        tx.merchant = payload["merchant"]
    if "description" in payload:
        tx.description = payload["description"]
    if "account_id" in payload:
        tx.account_id = _require_owned_account(db, user_id, payload["account_id"])
    if "to_account_id" in payload:
        tx.to_account_id = _require_owned_account(db, user_id, payload["to_account_id"])
    if "transaction_date" in payload and payload["transaction_date"]:
        try:
            tx.transaction_date = date.fromisoformat(str(payload["transaction_date"]).split()[0])
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="transaction_date must be YYYY-MM-DD") from exc

    _apply_balance_delta(db, user_id, old_snapshot, reverse=True)
    _apply_balance_delta(db, user_id, _snapshot_tx_balance(tx))

    log_audit_event(
        db=db,
        user_id=user_id,
        entity_type="transaction",
        entity_id=tx.id,
        action="update",
        actor="user",
        source="manual",
        payload={
            "previous": old_state,
            "updated": {
                "amount": float(tx.amount or 0),
                "type": tx.type,
                "category": tx.category,
                "subcategory": tx.subcategory,
                "account_id": str(tx.account_id) if tx.account_id else None,
                "to_account_id": str(tx.to_account_id) if tx.to_account_id else None,
                "merchant": tx.merchant,
                "transaction_date": str(tx.transaction_date),
            },
        },
    )

    db.commit()
    db.refresh(tx)


def delete_ledger_transaction(
    db: Session,
    user_id: str,
    tx_id: str,
) -> None:
    parsed_id = _parse_tx_id(tx_id)
    tx = db.query(Transaction).filter(Transaction.id == parsed_id, Transaction.user_id == user_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction record not found")

    old_snapshot = _snapshot_tx_balance(tx)
    _apply_balance_delta(db, user_id, old_snapshot, reverse=True)

    log_audit_event(
        db=db,
        user_id=user_id,
        entity_type="transaction",
        entity_id=tx.id,
        action="delete",
        actor="user",
        source="manual",
        payload={
            "deleted_record": {
                "amount": float(tx.amount or 0),
                "type": tx.type,
                "category": tx.category,
                "subcategory": tx.subcategory,
                "account_id": str(tx.account_id) if tx.account_id else None,
                "to_account_id": str(tx.to_account_id) if tx.to_account_id else None,
                "transaction_date": str(tx.transaction_date),
            }
        },
    )

    db.delete(tx)
    db.commit()
