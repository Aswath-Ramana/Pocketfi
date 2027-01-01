"""Asset pricing orchestration, global cache persistence, and stale fallback."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Sequence

from sqlalchemy.orm import Session

from app.models.finance import Asset
from app.models.pricing import AssetPriceCache
from app.services.pricing.amfi_provider import AmfiNavProvider
from app.services.pricing.base import AssetPricingProvider, PriceQuote, PricingFetchError
from app.services.pricing.crypto_provider import CryptoProvider
from app.services.pricing.equity_provider import IndianEquityProvider
from app.services.pricing.gold_provider import GoldSgbProvider

logger = logging.getLogger(__name__)

_PRICE_DP = Decimal("0.0001")
_VALUE_DP = Decimal("0.01")


@dataclass
class PricingRefreshResult:
    updated: int = 0
    stale: int = 0
    failed: int = 0
    skipped: int = 0
    errors: list[dict[str, str]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "updated": self.updated,
            "stale": self.stale,
            "failed": self.failed,
            "errors": self.errors,
        }


def default_providers() -> list[AssetPricingProvider]:
    return [
        AmfiNavProvider(),
        IndianEquityProvider(),
        GoldSgbProvider(),
        CryptoProvider(),
    ]


def _quantize_price(value: Decimal) -> Decimal:
    return value.quantize(_PRICE_DP, rounding=ROUND_HALF_UP)


def _quantize_value(value: Decimal) -> Decimal:
    return value.quantize(_VALUE_DP, rounding=ROUND_HALF_UP)


def _to_decimal(value: Any) -> Decimal | None:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except Exception:
        return None


def _quantity_for_asset(asset: Asset) -> Decimal | None:
    units = _to_decimal(asset.units)
    if units is not None and units > Decimal("0"):
        return units
    weight = _to_decimal(asset.weight_grams)
    if weight is not None and weight > Decimal("0"):
        return weight
    return None


def _find_provider(asset: Asset, providers: Sequence[AssetPricingProvider]) -> AssetPricingProvider | None:
    for provider in providers:
        if provider.supports(asset):
            return provider
    return None


def _upsert_price_cache(db: Session, quote: PriceQuote, asset_class: str | None) -> AssetPriceCache:
    metadata_payload = dict(quote.metadata or {})
    if quote.assumptions:
        metadata_payload["assumptions"] = quote.assumptions
    metadata_json = json.dumps(metadata_payload) if metadata_payload else None

    entry = (
        db.query(AssetPriceCache)
        .filter(AssetPriceCache.instrument_key == quote.instrument_key)
        .first()
    )
    now = datetime.now(timezone.utc)
    if entry is None:
        entry = AssetPriceCache(
            instrument_key=quote.instrument_key,
            asset_class=asset_class,
            price=_quantize_price(quote.price),
            currency=quote.currency,
            source=quote.source,
            priced_at=quote.priced_at,
            status=quote.status,
            metadata_json=metadata_json,
            updated_at=now,
        )
        db.add(entry)
    else:
        entry.asset_class = asset_class or entry.asset_class
        entry.price = _quantize_price(quote.price)
        entry.currency = quote.currency
        entry.source = quote.source
        entry.priced_at = quote.priced_at
        entry.status = quote.status
        entry.metadata_json = metadata_json
        entry.updated_at = now
    return entry


def _get_cached_price(db: Session, instrument_key: str) -> AssetPriceCache | None:
    return (
        db.query(AssetPriceCache)
        .filter(AssetPriceCache.instrument_key == instrument_key)
        .first()
    )


def _apply_quote_to_asset(asset: Asset, quote: PriceQuote) -> None:
    price = _quantize_price(quote.price)
    if price <= Decimal("0"):
        raise ValueError("Refusing to apply non-positive price to asset")

    asset.price_source = quote.source
    asset.priced_at = quote.priced_at
    asset.price_status = quote.status
    asset.last_valid_price = price

    qty = _quantity_for_asset(asset)
    if qty is not None and qty > Decimal("0"):
        asset.current_value = _quantize_value(qty * price)


def _mark_asset_stale_preserving_price(
    db: Session,
    asset: Asset,
    instrument_key: str,
) -> bool:
    """Mark asset stale without EVER overwriting last_valid_price with 0 or NULL.

    Returns True if a last-known-good price is preserved (either on the asset or in cache).
    """
    existing = _to_decimal(asset.last_valid_price)
    if existing is not None and existing > Decimal("0"):
        asset.price_status = "stale"
        return True

    cached = _get_cached_price(db, instrument_key)
    if cached is not None:
        cached_price = _to_decimal(cached.price)
        if cached_price is not None and cached_price > Decimal("0"):
            asset.last_valid_price = _quantize_price(cached_price)
            asset.price_source = cached.source
            asset.priced_at = cached.priced_at
            asset.price_status = "stale"
            qty = _quantity_for_asset(asset)
            if qty is not None and qty > Decimal("0"):
                asset.current_value = _quantize_value(qty * cached_price)
            return True

    if asset.price_source:
        asset.price_status = "stale"
    return False


async def refresh_user_asset_prices(
    db: Session,
    user_id: str,
    providers: Sequence[AssetPricingProvider] | None = None,
) -> PricingRefreshResult:
    """Refresh all priceable assets for a single user, preserving last-known-good prices on failure."""
    active_providers = list(providers) if providers is not None else default_providers()
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    result = PricingRefreshResult()

    for asset in assets:
        provider = _find_provider(asset, active_providers)
        if provider is None:
            result.skipped += 1
            continue

        instrument_key = provider.instrument_key_for(asset)
        if not instrument_key:
            result.skipped += 1
            continue

        try:
            quote = await provider.fetch_quote(instrument_key, asset=asset)
            if quote is None or _to_decimal(quote.price) is None or quote.price <= Decimal("0"):
                raise PricingFetchError(f"No valid positive quote for {instrument_key}")

            _upsert_price_cache(db, quote, asset.asset_class)
            _apply_quote_to_asset(asset, quote)
            result.updated += 1
        except Exception as exc:
            logger.warning(
                "Pricing refresh failed for asset=%s key=%s provider=%s: %s",
                asset.id,
                instrument_key,
                provider.provider_name,
                exc,
            )
            has_preserved = _mark_asset_stale_preserving_price(db, asset, instrument_key)
            if has_preserved:
                result.stale += 1
            else:
                result.failed += 1
            result.errors.append(
                {
                    "asset_id": str(asset.id),
                    "instrument_key": instrument_key,
                    "provider": provider.provider_name,
                    "error": str(exc),
                }
            )

    db.commit()
    return result


async def refresh_all_users_prices(
    db: Session,
    providers: Sequence[AssetPricingProvider] | None = None,
) -> dict[str, Any]:
    """Nightly worker entrypoint: refresh prices for all users owning assets."""
    active_providers = list(providers) if providers is not None else default_providers()
    user_rows = db.query(Asset.user_id).distinct().all()
    user_ids = [row[0] for row in user_rows if row and row[0]]

    total = PricingRefreshResult()
    for user_id in user_ids:
        res = await refresh_user_asset_prices(db, user_id, providers=active_providers)
        total.updated += res.updated
        total.stale += res.stale
        total.failed += res.failed
        total.skipped += res.skipped
        total.errors.extend(res.errors)

    return {
        "users": len(user_ids),
        "updated": total.updated,
        "stale": total.stale,
        "failed": total.failed,
        "skipped": total.skipped,
        "errors": total.errors,
    }
