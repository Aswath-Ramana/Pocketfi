"""Optional crypto INR quote provider."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

import httpx

from app.core.http_client import SimpleCircuitBreaker
from app.models.finance import Asset
from app.services.pricing.base import (
    AssetPricingProvider,
    PriceQuote,
    PricingFetchError,
    get_with_retry,
)

COINGECKO_SIMPLE_PRICE_URL = "https://api.coingecko.com/api/v3/simple/price"

_SYMBOL_TO_COINGECKO_ID: dict[str, str] = {
    "BTC": "bitcoin",
    "ETH": "ethereum",
    "SOL": "solana",
    "USDT": "tether",
    "USDC": "usd-coin",
    "MATIC": "matic-network",
    "POL": "polygon-ecosystem-token",
    "BNB": "binancecoin",
    "XRP": "ripple",
}


class CryptoProvider(AssetPricingProvider):
    """Fetches optional INR spot quotes for crypto holdings."""

    provider_name = "crypto_inr"
    supported_asset_classes = frozenset({"crypto", "cryptocurrency", "digital_asset"})

    def __init__(
        self,
        *,
        quote_url: str = COINGECKO_SIMPLE_PRICE_URL,
        http_client: httpx.AsyncClient | None = None,
        breaker: SimpleCircuitBreaker | None = None,
    ) -> None:
        self.quote_url = quote_url
        self.http_client = http_client
        self.breaker = breaker

    def instrument_key_for(self, asset: Asset) -> str | None:
        raw = (asset.symbol or "").strip().upper()
        if not raw:
            return None
        coin_id = _SYMBOL_TO_COINGECKO_ID.get(raw, raw.lower())
        return f"crypto:{coin_id}:inr"

    async def fetch_quote(self, instrument_key: str, *, asset: Asset | None = None) -> PriceQuote | None:
        parts = instrument_key.split(":")
        if len(parts) < 2 or not parts[1]:
            return None
        coin_id = parts[1]

        res = await get_with_retry(
            self.quote_url,
            params={"ids": coin_id, "vs_currencies": "inr"},
            client=self.http_client,
            circuit_key=self.provider_name,
            breaker=self.breaker,
        )
        try:
            payload = res.json()
        except ValueError as exc:
            raise PricingFetchError(f"Invalid JSON payload for crypto {coin_id}") from exc

        raw_price = None
        if isinstance(payload, dict):
            entry = payload.get(coin_id)
            if isinstance(entry, dict):
                raw_price = entry.get("inr")
            elif "price" in payload:
                raw_price = payload.get("price")

        if raw_price is None:
            raise PricingFetchError(f"No INR price returned for crypto {coin_id}")
        try:
            price = Decimal(str(raw_price))
        except InvalidOperation as exc:
            raise PricingFetchError(f"Invalid crypto price for {coin_id}: {raw_price}") from exc
        if price <= Decimal("0"):
            raise PricingFetchError(f"Non-positive crypto price for {coin_id}")

        return PriceQuote(
            instrument_key=instrument_key,
            price=price,
            source=self.provider_name,
            currency="INR",
            priced_at=datetime.now(timezone.utc),
            status="fresh",
            assumptions="Spot crypto INR price from public aggregator feed.",
            metadata={"coin_id": coin_id},
        )
