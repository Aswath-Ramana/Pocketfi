from datetime import date
from typing import Any, Dict, List

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.entitlements import check_numeric_limit
from app.core.security import get_current_user
from app.models.finance import Account
from app.schemas.finance import AccountResponse
from app.services.account_holdings_service import (
    GENERIC_ASSET_CLASSES,
    _apply_holding_to_asset,
    _apply_holding_to_liability,
    _asset_class_for_account,
    _assets_for_account,
    _cash_asset_class_for_account,
    _extract_holding_payload,
    _get_account_for_user,
    _infer_asset_class_from_account,
    _is_liability_account,
    _liabilities_for_account,
    _parse_optional_date,
    _persist_account_holdings,
    _remove_opposite_holdings,
    _resolve_asset_class_for_account,
    _resolve_holding_classification,
    apply_account_updates,
    delete_account_and_holdings,
    ensure_all_account_portfolio_holdings,
    ensure_asset_for_account,
    ensure_cash_asset_for_account,
    ensure_liability_for_account,
    extract_holding_payload,
    get_account_for_user,
    persist_account_holdings,
    sync_account_to_assets_and_liabilities,
    sync_asset_to_account,
    sync_liability_to_account,
)
from app.services.portfolio_aggregation_service import (
    assert_unique_portfolio_name,
    cleanup_duplicate_account_portfolio_records,
    clear_orphan_holdings_for_account_name,
)

router = APIRouter(prefix="/accounts", tags=["Accounts"])


@router.get("", response_model=List[AccountResponse])
def list_accounts(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    cleanup_duplicate_account_portfolio_records(db, user_id)
    ensure_all_account_portfolio_holdings(db, user_id)
    return db.query(Account).filter(Account.user_id == user_id).order_by(Account.created_at.asc()).all()


@router.post("", response_model=AccountResponse)
def create_account(
    payload: Dict[str, Any] = Body(...),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    raw_name = str(payload.get("name") or "").strip()
    if not raw_name:
        raise HTTPException(status_code=400, detail="Account name is required.")

    acc_type = str(payload.get("type") or "bank").lower()
    existing_accounts = db.query(Account).filter(Account.user_id == user_id).all()
    check_numeric_limit(db, user_id, "accounts", len(existing_accounts))
    if acc_type == "credit_card":
        cc_count = sum(1 for a in existing_accounts if a.type == "credit_card")
        check_numeric_limit(db, user_id, "credit_cards", cc_count)
    if acc_type in {"cash", "wallet"}:
        wallet_count = sum(1 for a in existing_accounts if a.type in {"cash", "wallet"})
        check_numeric_limit(db, user_id, "wallets", wallet_count)

    clear_orphan_holdings_for_account_name(db, user_id, raw_name)

    try:
        clean_name = assert_unique_portfolio_name(db, user_id, raw_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    op_bal = float(payload.get("opening_balance") or 0.0)
    bal_as_of = payload.get("balance_as_of")
    bal_as_of_date = (_parse_optional_date(bal_as_of) or date.today()) if bal_as_of else date.today()

    acc = Account(
        user_id=user_id,
        name=clean_name,
        type=payload.get("type", "bank"),
        opening_balance=op_bal,
        balance=float(payload["balance"]) if payload.get("balance") is not None else op_bal,
        balance_as_of=bal_as_of_date,
    )
    db.add(acc)
    db.flush()
    acc_id = acc.id

    holding = extract_holding_payload(payload)
    persist_account_holdings(db, user_id, acc, holding, preserve_account_id=acc_id)

    saved = db.query(Account).filter(Account.id == acc_id, Account.user_id == user_id).first()
    if not saved:
        raise HTTPException(
            status_code=409,
            detail="Account could not be saved because a duplicate account already exists.",
        )
    return saved


@router.put("/{id}", response_model=AccountResponse)
def update_account(
    id: str,
    payload: Dict[str, Any] = Body(...),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    acc = get_account_for_user(db, user_id, id)
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    previous_name_lower = acc.name.lower()
    apply_account_updates(db, user_id, acc, payload)

    holding = extract_holding_payload(payload)
    db.flush()
    persist_account_holdings(
        db,
        user_id,
        acc,
        holding,
        previous_name_lower,
        preserve_account_id=acc.id,
    )
    saved = db.query(Account).filter(Account.id == acc.id, Account.user_id == user_id).first()
    if not saved:
        raise HTTPException(status_code=404, detail="Account not found after update.")
    return saved


@router.delete("/{id}")
def delete_account(
    id: str,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    acc = get_account_for_user(db, user_id, id)
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    delete_account_and_holdings(db, user_id, acc)
    return {"message": "Account deleted successfully", "status": "success"}
