"""Server-side promo code validation, discount calculation, and redemption."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.models.admin_ops import PromoCode, PromoRedemption


def parse_applicable_plans(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x).strip().lower() for x in data if str(x).strip()]
    except (ValueError, TypeError):
        pass
    return [x.strip().lower() for x in raw.split(",") if x.strip()]


def validate_and_calculate_promo(
    db: Session,
    *,
    code: str,
    plan_id: str,
    list_price_inr: float,
) -> dict[str, Any]:
    """Validate a promo code against DB rules and compute the discount.

    Raises ValueError with a safe, user-facing message on invalid codes.
    """
    clean_code = (code or "").strip().upper()
    if not clean_code:
        raise ValueError("Promo code is empty.")

    promo = db.query(PromoCode).filter(PromoCode.code == clean_code).first()
    if not promo:
        raise ValueError("Invalid promo code.")
    if not promo.is_active:
        raise ValueError("This promo code is no longer active.")

    now = datetime.now(timezone.utc)
    if promo.expires_at is not None:
        exp = promo.expires_at if promo.expires_at.tzinfo else promo.expires_at.replace(tzinfo=timezone.utc)
        if exp < now:
            raise ValueError("This promo code has expired.")

    if promo.max_redemptions is not None and int(promo.redeemed_count or 0) >= int(promo.max_redemptions):
        raise ValueError("This promo code has reached its maximum redemptions.")

    allowed_plans = parse_applicable_plans(promo.applicable_plans)
    if allowed_plans and plan_id.lower() not in allowed_plans:
        raise ValueError("This promo code does not apply to the selected plan.")

    val = float(promo.discount_value or 0)
    discount_inr = 0.0
    trial_days = 0
    if promo.discount_type == "percent":
        pct = max(0.0, min(val, 100.0))
        discount_inr = round(list_price_inr * (pct / 100.0), 2)
    elif promo.discount_type == "flat":
        discount_inr = round(min(max(0.0, val), list_price_inr), 2)
    elif promo.discount_type == "trial_days":
        trial_days = int(max(0, val))
        discount_inr = 0.0

    final_amount = round(max(0.0, list_price_inr - discount_inr), 2)
    return {
        "promo": promo,
        "code": promo.code,
        "discount_type": promo.discount_type,
        "discount_value": val,
        "discount_inr": discount_inr,
        "trial_days": trial_days,
        "final_amount_inr": final_amount,
        "creator_tag": promo.creator_tag,
    }


def record_promo_redemption(
    db: Session,
    *,
    promo: PromoCode,
    user_id: str,
    plan_id: str,
    payment_id: str | None,
    discount_inr: float,
) -> PromoRedemption:
    """Increment promo redeemed_count and append a PromoRedemption row."""
    promo.redeemed_count = int(promo.redeemed_count or 0) + 1
    redemption = PromoRedemption(
        promo_code_id=promo.id,
        code=promo.code,
        user_id=user_id,
        plan_id=plan_id,
        payment_id=payment_id,
        discount_inr=Decimal(str(round(discount_inr, 2))),
        creator_tag=promo.creator_tag,
    )
    db.add(redemption)
    return redemption
