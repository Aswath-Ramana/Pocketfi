"""Single definition of what counts as income and expense in cash-flow reports.

Convention (documented in docs/FINANCIAL_CALCULATIONS.md):

* Amounts are stored as positive ``Numeric(15, 2)``; direction comes from ``type``.
* Cash-flow **income** = ``type == "income"`` rows that are not transfers, refunds,
  investment movements, or void/reversed rows.
* Cash-flow **expense** = ``type == "expense"`` rows under the same exclusions.
* Transfers between the user's own accounts, credit-card bill payments and money
  moved to investments are balance-sheet movements. They are never income or expense.
  The "in" leg of an imported transfer keeps ``type == "income"``, so ``type`` alone
  is not enough: ``transaction_nature`` and ``transfer_group_id`` must be consulted.
* Refunds are not income. They are reported separately and are not netted against
  expense, so category and month totals still reconcile to the gross expense total.
  (Product decision pending: see FINANCIAL_CALCULATIONS.md.)
* Loan EMIs (``LOAN_PAYMENT``) remain expenses.
"""

from __future__ import annotations

from typing import Any, Literal

from sqlalchemy import and_, func, not_, or_

from app.models.finance import Transaction

CashFlowKind = Literal["income", "expense", "refund", "excluded"]

NON_CASH_FLOW_NATURES: frozenset[str] = frozenset(
    {
        "INTERNAL_TRANSFER",
        "CREDIT_CARD_PAYMENT",
        "INVESTMENT_TRANSFER",
        "INVESTMENT_TRANSACTION",
    }
)
REFUND_NATURE = "REFUND"
VOID_STATUSES: frozenset[str] = frozenset({"void", "voided", "cancelled", "canceled", "reversed", "failed"})


def classify_cash_flow(
    *,
    tx_type: str | None,
    nature: str | None = None,
    status: str | None = None,
) -> CashFlowKind:
    """Classify one transaction for cash-flow reporting."""
    if (status or "posted").strip().lower() in VOID_STATUSES:
        return "excluded"
    t = (tx_type or "").strip().lower()
    n = (nature or "").strip().upper()
    if t not in {"income", "expense"}:
        return "excluded"
    if n in NON_CASH_FLOW_NATURES:
        return "excluded"
    if n == REFUND_NATURE:
        return "refund"
    return t  # type: ignore[return-value]


def cash_flow_criteria(kind: Literal["income", "expense", "refund"]) -> Any:
    """SQLAlchemy criteria equivalent to :func:`classify_cash_flow` for one kind.

    NULL ``transaction_nature`` (manual / legacy rows) is treated as unclassified, so
    the row falls back to its ``type``.
    """
    nature = func.upper(func.coalesce(Transaction.transaction_nature, ""))
    status_ok = not_(func.lower(func.coalesce(Transaction.status, "posted")).in_(VOID_STATUSES))
    if kind == "refund":
        return and_(Transaction.type.in_(["income", "expense"]), nature == REFUND_NATURE, status_ok)
    return and_(
        Transaction.type == kind,
        not_(nature.in_(NON_CASH_FLOW_NATURES)),
        nature != REFUND_NATURE,
        status_ok,
    )


def any_cash_flow_criteria() -> Any:
    return or_(cash_flow_criteria("income"), cash_flow_criteria("expense"))
