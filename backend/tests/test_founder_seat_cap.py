"""Tests for Founder Lifetime seat cap enforcement and bounded AI credit allowance."""

from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.core.entitlements import (
    FOUNDER_MONTHLY_AI_CREDITS_DEFAULT,
    consume_usage_quota,
    get_entitlements_summary,
    get_founder_monthly_ai_credits,
    get_monthly_ai_credit_limit,
)
from app.models.billing import BillingPricingConfig, UserEntitlement
from app.services.billing_pricing_service import get_or_create_pricing_config
from app.services.billing_service import (
    PRICING_PLANS,
    activate_subscription_from_plan,
    create_pending_payment,
    fulfill_payment,
    resolve_checkout_amount,
)
from tests.conftest import create_test_profile


def _reset_founder_config(db, *, cap: int = 2, claimed: int = 0, credits: int = 250) -> BillingPricingConfig:
    cfg = get_or_create_pricing_config(db)
    cfg.founder_seat_cap = cap
    cfg.founder_seats_claimed = claimed
    cfg.founder_monthly_ai_credits = credits
    db.commit()
    db.refresh(cfg)
    return cfg


def test_founder_seat_cap_prevents_overselling_atomically(db):
    """Atomic SQL increment must allow claiming up to cap and reject overselling with 409."""
    _reset_founder_config(db, cap=1, claimed=0, credits=250)

    user1 = create_test_profile(db)
    user2 = create_test_profile(db)

    # Before cap is hit, both checkout quotes can be resolved
    quote1 = resolve_checkout_amount(db, user1.user_id, "pro_lifetime")
    assert quote1["plan"]["id"] == "pro_lifetime"

    p1 = create_pending_payment(db, user1.user_id, "pro_lifetime", 999, 0)
    p2 = create_pending_payment(db, user2.user_id, "pro_lifetime", 999, 0)

    # First fulfillment succeeds and claims the sole seat
    res1 = fulfill_payment(
        db,
        p1,
        provider_payment_id=f"pay_{uuid.uuid4().hex[:10]}",
        payment_method="upi",
        raw_reference="{}",
        status="success",
    )
    assert res1["payment_status"] == "captured"
    assert res1["already_processed"] is False

    cfg = db.query(BillingPricingConfig).order_by(BillingPricingConfig.updated_at.desc()).first()
    assert int(cfg.founder_seats_claimed) == 1

    # Second fulfillment hits the atomic WHERE founder_seats_claimed < founder_seat_cap guard -> 409
    with pytest.raises(HTTPException) as exc_info:
        fulfill_payment(
            db,
            p2,
            provider_payment_id=f"pay_{uuid.uuid4().hex[:10]}",
            payment_method="upi",
            raw_reference="{}",
            status="success",
        )
    assert exc_info.value.status_code == 409
    assert "seat cap" in str(exc_info.value.detail).lower()

    # Payment 2 must NOT be marked captured
    db.refresh(p2)
    assert p2.status == "pending"

    # Seat count must not exceed cap
    db.refresh(cfg)
    assert int(cfg.founder_seats_claimed) == 1

    # Subsequent checkout creation must also fail with 409
    user3 = create_test_profile(db)
    with pytest.raises(HTTPException) as checkout_exc:
        resolve_checkout_amount(db, user3.user_id, "pro_lifetime")
    assert checkout_exc.value.status_code == 409

    # Cleanup
    db.execute(
        text("UPDATE billing_pricing_config SET founder_seat_cap = 500, founder_seats_claimed = 0")
    )
    db.commit()


def test_founder_lifetime_legacy_plan_also_enforces_seat_cap(db):
    """Legacy founder_lifetime fulfillments must also increment and respect the seat cap."""
    _reset_founder_config(db, cap=1, claimed=1, credits=250)

    user = create_test_profile(db)
    payment = create_pending_payment(db, user.user_id, "founder_lifetime", 6999, 0)

    with pytest.raises(HTTPException) as exc_info:
        fulfill_payment(
            db,
            payment,
            provider_payment_id=f"pay_{uuid.uuid4().hex[:10]}",
            payment_method="card",
            raw_reference="{}",
            status="success",
        )
    assert exc_info.value.status_code == 409

    # Cleanup
    db.execute(
        text("UPDATE billing_pricing_config SET founder_seat_cap = 500, founder_seats_claimed = 0")
    )
    db.commit()


def test_lifetime_plan_ai_credits_are_bounded(db):
    """pro_lifetime and founder_lifetime plans must be bounded to founder_monthly_ai_credits (default 250)."""
    _reset_founder_config(db, cap=500, claimed=0, credits=FOUNDER_MONTHLY_AI_CREDITS_DEFAULT)

    user = create_test_profile(db)
    pro_lifetime = next(p for p in PRICING_PLANS if p["id"] == "pro_lifetime")
    activate_subscription_from_plan(db, user.user_id, pro_lifetime)

    assert get_founder_monthly_ai_credits(db) == 250
    assert get_monthly_ai_credit_limit(db, user.user_id) == 250

    summary = get_entitlements_summary(db, user.user_id)
    assert summary["limits"]["arthur_messages_per_month"] == 250
    assert summary["meters"]["arthur_ai"]["limit"] == 250
    assert summary["meters"]["arthur_ai"]["unlimited"] is False

    # Lower configured limit temporarily to verify quota enforcement raises 402
    _reset_founder_config(db, cap=500, claimed=0, credits=2)
    assert get_monthly_ai_credit_limit(db, user.user_id) == 2

    consume_usage_quota(db, user.user_id, "arthur_messages_per_month")
    consume_usage_quota(db, user.user_id, "arthur_messages_per_month")
    with pytest.raises(HTTPException) as exc_info:
        consume_usage_quota(db, user.user_id, "arthur_messages_per_month")
    assert exc_info.value.status_code == 402

    # Non-lifetime pro_annual user still gets the standard 500 limit
    annual_user = create_test_profile(db)
    pro_annual = next(p for p in PRICING_PLANS if p["id"] == "pro_annual")
    activate_subscription_from_plan(db, annual_user.user_id, pro_annual)
    assert get_monthly_ai_credit_limit(db, annual_user.user_id) == 500

    # Cleanup
    _reset_founder_config(db, cap=500, claimed=0, credits=250)
