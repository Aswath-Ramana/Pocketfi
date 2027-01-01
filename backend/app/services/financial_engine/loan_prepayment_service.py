"""Deterministic loan prepayment & early closure simulator (Decimal precision)."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Literal

TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
TWELVE = Decimal("12")

PrepaymentMode = Literal["reduce_tenure", "reduce_emi"]


def _q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _to_decimal(value: Any, field: str) -> Decimal:
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"Invalid decimal for {field}: {value}") from exc


def compute_emi(principal: Decimal, annual_rate_pct: Decimal, tenure_months: int) -> Decimal:
    principal = max(ZERO, principal)
    n = max(1, int(tenure_months))
    if principal == ZERO:
        return ZERO
    if annual_rate_pct <= ZERO:
        return _q2(principal / Decimal(n))
    r = (annual_rate_pct / HUNDRED) / TWELVE
    factor = (Decimal("1") + r) ** n
    emi = principal * r * factor / (factor - Decimal("1"))
    return _q2(emi)


def _run_amortization(
    *,
    principal: Decimal,
    annual_rate_pct: Decimal,
    tenure_months: int,
    emi: Decimal,
    one_time_prepayment: Decimal = ZERO,
    one_time_month: int = 1,
    extra_monthly_payment: Decimal = ZERO,
    mode: PrepaymentMode = "reduce_tenure",
    foreclosure_fee_pct: Decimal = ZERO,
    max_months: int = 1200,
) -> dict[str, Any]:
    balance = _q2(max(ZERO, principal))
    r = (annual_rate_pct / HUNDRED) / TWELVE if annual_rate_pct > ZERO else ZERO
    current_emi = _q2(emi)
    total_interest = ZERO
    total_principal_paid = ZERO
    total_foreclosure_fee = ZERO
    month = 0

    while balance > ZERO and month < max_months:
        month += 1
        interest = _q2(balance * r)
        total_interest += interest
        balance += interest

        # Apply scheduled EMI (or remaining balance if lower)
        scheduled_payment = min(balance, current_emi)
        balance -= scheduled_payment
        total_principal_paid += scheduled_payment - interest

        # Apply extra monthly payment
        if balance > ZERO and extra_monthly_payment > ZERO:
            extra = min(balance, extra_monthly_payment)
            balance -= extra
            total_principal_paid += extra

        # Apply one-time lump-sum prepayment
        if balance > ZERO and one_time_prepayment > ZERO and month == one_time_month:
            lump = min(balance, one_time_prepayment)
            fee = _q2(lump * foreclosure_fee_pct / HUNDRED) if foreclosure_fee_pct > ZERO else ZERO
            total_foreclosure_fee += fee
            balance -= lump
            total_principal_paid += lump
            remaining_months = max(1, tenure_months - month)
            if balance > ZERO and mode == "reduce_emi":
                current_emi = compute_emi(balance, annual_rate_pct, remaining_months)

        balance = _q2(balance)
        if balance < Decimal("0.01"):
            balance = ZERO

    return {
        "months": month,
        "monthly_emi": current_emi,
        "initial_emi": _q2(emi),
        "total_interest": _q2(total_interest),
        "foreclosure_charges": _q2(total_foreclosure_fee),
        "total_paid": _q2(principal + total_interest + total_foreclosure_fee),
        "remaining_balance": balance,
    }


def simulate_loan_prepayment(
    *,
    principal: Decimal | float | int | str,
    annual_rate_pct: Decimal | float | int | str,
    tenure_months: int,
    one_time_prepayment: Decimal | float | int | str = ZERO,
    one_time_month: int = 1,
    extra_monthly_payment: Decimal | float | int | str = ZERO,
    mode: PrepaymentMode = "reduce_tenure",
    foreclosure_fee_pct: Decimal | float | int | str = ZERO,
) -> dict[str, Any]:
    """Compare baseline schedule vs one-time prepayment, extra monthly, and early closure."""
    p = _q2(_to_decimal(principal, "principal"))
    rate = _q2(_to_decimal(annual_rate_pct, "annual_rate_pct"))
    n = int(tenure_months)
    lump = _q2(_to_decimal(one_time_prepayment, "one_time_prepayment"))
    extra = _q2(_to_decimal(extra_monthly_payment, "extra_monthly_payment"))
    fee_pct = _q2(_to_decimal(foreclosure_fee_pct, "foreclosure_fee_pct"))

    if p <= ZERO:
        raise ValueError("principal must be > 0")
    if rate < ZERO or rate > Decimal("60"):
        raise ValueError("annual_rate_pct must be between 0 and 60")
    if n < 1 or n > 600:
        raise ValueError("tenure_months must be between 1 and 600")
    if lump < ZERO:
        raise ValueError("one_time_prepayment cannot be negative")
    if extra < ZERO:
        raise ValueError("extra_monthly_payment cannot be negative")
    if fee_pct < ZERO or fee_pct > Decimal("15"):
        raise ValueError("foreclosure_fee_pct must be between 0 and 15")
    if mode not in ("reduce_tenure", "reduce_emi"):
        raise ValueError("mode must be 'reduce_tenure' or 'reduce_emi'")

    lump_month = max(1, min(n, int(one_time_month)))
    base_emi = compute_emi(p, rate, n)

    normal = _run_amortization(
        principal=p,
        annual_rate_pct=rate,
        tenure_months=n,
        emi=base_emi,
    )
    one_time = _run_amortization(
        principal=p,
        annual_rate_pct=rate,
        tenure_months=n,
        emi=base_emi,
        one_time_prepayment=lump,
        one_time_month=lump_month,
        mode=mode,
        foreclosure_fee_pct=fee_pct,
    )
    monthly_extra = _run_amortization(
        principal=p,
        annual_rate_pct=rate,
        tenure_months=n,
        emi=base_emi,
        extra_monthly_payment=extra,
        mode="reduce_tenure",
    )
    combined = _run_amortization(
        principal=p,
        annual_rate_pct=rate,
        tenure_months=n,
        emi=base_emi,
        one_time_prepayment=lump,
        one_time_month=lump_month,
        extra_monthly_payment=extra,
        mode=mode,
        foreclosure_fee_pct=fee_pct,
    )

    early_closure_fee = _q2(p * fee_pct / HUNDRED)
    early_closure = {
        "months": 0,
        "monthly_emi": ZERO,
        "total_interest": ZERO,
        "foreclosure_charges": early_closure_fee,
        "total_paid": _q2(p + early_closure_fee),
        "interest_saved": normal["total_interest"],
        "net_savings": _q2(normal["total_interest"] - early_closure_fee),
        "months_saved": normal["months"],
    }

    def _enrich(scenario: dict[str, Any]) -> dict[str, Any]:
        interest_saved = _q2(normal["total_interest"] - scenario["total_interest"])
        net_savings = _q2(interest_saved - scenario["foreclosure_charges"])
        return {
            **scenario,
            "interest_saved": interest_saved,
            "net_savings": net_savings,
            "months_saved": max(0, normal["months"] - scenario["months"]),
        }

    return {
        "mode": mode,
        "principal": p,
        "annual_rate_pct": rate,
        "tenure_months": n,
        "base_emi": base_emi,
        "foreclosure_fee_pct": fee_pct,
        "normal_schedule": normal,
        "one_time_prepayment": _enrich(one_time),
        "extra_monthly_payment": _enrich(monthly_extra),
        "combined_prepayment": _enrich(combined),
        "early_closure": early_closure,
    }
