"""Indian equity (NSE/BSE) quote provider."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx

from app.core.http_client import SimpleCircuitBreaker
from app.models.finance import Asset
from app.services.pricing.base import (
    AssetPricingProvider,
    PriceQuote,
    PricingFetchError,
    get_with_retry,
)

DEFAULT_EQUITY_QUOTE_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"


def normalize_indian_symbol(symbol: str) -> str:
    cleaned = symbol.strip().upper()
    if not cleaned:
        return ""
    if cleaned.endswith(".NS") or cleaned.endswith(".BO"):
        return cleaned
    return f"{cleaned}.NS"


def _extract_price_from_payload(payload: dict[str, Any]) -> tuple[Decimal | None, str]:
    # Simple format: {"price": "2450.75", "currency": "INR"}
    if "price" in payload and payload["price"] is not None:
        try:
            price = Decimal(str(payload["price"]))
            currency = str(payload.get("currency") or "INR").upper()
            return (price if price > Decimal("0") else None), currency
        except InvalidOperation:
            return None, "INR"

    # Yahoo chart format: {"chart": {"result": [{"meta": {"regularMarketPrice": 2450.75, "currency": "INR"}}]}}
    chart = payload.get("chart")
    if isinstance(chart, dict):
        results = chart.get("result")
        if isinstance(results, list) and results:
            meta = results[0].get("meta") if isinstance(results[0], dict) else None
            if isinstance(meta, dict) and meta.get("regularMarketPrice") is not None:
                try:
                    price = Decimal(str(meta["regularMarketPrice"]))
                    currency = str(meta.get("currency") or "INR").upper()
                    return (price if price > Decimal("0") else None), currency
                except InvalidOperation:
                    return None, "INR"

    return None, "INR"


class IndianEquityProvider(AssetPricingProvider):
    """Fetches NSE/BSE equity quotes from a configurable JSON endpoint."""

    provider_name = "indian_equity"
    supported_asset_classes = frozenset(
        {
            "stock",
            "stocks",
            "equity",
            "indian_equity",
            "shares",
            "etf",
        }
    )

    def __init__(
        self,
        *,
        quote_url_template: str = DEFAULT_EQUITY_QUOTE_URL,
        http_client: httpx.AsyncClient | None = None,
        breaker: SimpleCircuitBreaker | None = None,
    ) -> None:
        self.quote_url_template = quote_url_template
        self.http_client = http_client
        self.breaker = breaker

    def instrument_key_for(self, asset: Asset) -> str | None:
        raw_symbol = asset.symbol or ""
        norm = normalize_indian_symbol(raw_symbol)
        if not norm:
            return None
        return f"eq:{norm}"

    async def fetch_quote(self, instrument_key: str, *, asset: Asset | None = None) -> PriceQuote | None:
        symbol = instrument_key.removeprefix("eq:")
        if not symbol:
            return None
        url = self.quote_url_template.format(symbol=symbol)
        res = await get_with_retry(
            url,
            headers={"User-Agent": "PocketFi-Pricing/1.0"},
            client=self.http_client,
            circuit_key=self.provider_name,
            breaker=self.breaker,
        )
        try:
            payload = res.json()
        except ValueError as exc:
            raise PricingFetchError(f"Invalid JSON quote payload for {symbol}") from exc
        if not isinstance(payload, dict):
            raise PricingFetchError(f"Unexpected quote payload shape for {symbol}")

        price, currency = _extract_price_from_payload(payload)
        if price is None or price <= Decimal("0"):
            raise PricingFetchError(f"No positive price returned for equity {symbol}")

        return PriceQuote(
            instrument_key=instrument_key,
            price=price,
            source=self.provider_name,
            currency=currency,
            priced_at=datetime.now(timezone.utc),
            status="fresh",
            assumptions="Latest market quote fetched from NSE/BSE ticker endpoint.",
            metadata={"symbol": symbol},
        )
