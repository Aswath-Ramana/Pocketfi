"""Unified pricing provider interface, quote model, and shared HTTP retry helper."""

from __future__ import annotations

import asyncio
import random
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

import httpx

from app.core.http_client import SimpleCircuitBreaker, get_shared_async_client
from app.models.finance import Asset

PriceStatus = Literal["fresh", "stale", "manual"]

_TRANSIENT_STATUS_CODES = frozenset({408, 429, 500, 502, 503, 504})
pricing_circuit_breaker = SimpleCircuitBreaker(failure_threshold=3, recovery_seconds=30.0)


class PricingFetchError(Exception):
    """Raised when a pricing provider fails to obtain a valid quote."""


@dataclass(frozen=True)
class PriceQuote:
    instrument_key: str
    price: Decimal
    source: str
    currency: str
    priced_at: datetime
    status: PriceStatus = "fresh"
    assumptions: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


def normalize_asset_class(asset_class: str | None) -> str:
    return (asset_class or "").strip().lower().replace("-", "_").replace(" ", "_")


async def get_with_retry(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    max_attempts: int = 2,
    base_delay: float = 0.25,
    client: httpx.AsyncClient | None = None,
    circuit_key: str | None = None,
    breaker: SimpleCircuitBreaker | None = None,
) -> httpx.Response:
    """GET with bounded exponential backoff + jitter and optional circuit breaker."""
    cb = breaker or pricing_circuit_breaker
    if circuit_key and cb.is_open(circuit_key):
        raise PricingFetchError(f"Circuit breaker open for pricing provider '{circuit_key}'")

    http_client = client or get_shared_async_client()
    last_exc: Exception | None = None

    for attempt in range(1, max(1, max_attempts) + 1):
        try:
            res = await http_client.get(url, headers=headers, params=params)
            if res.status_code not in _TRANSIENT_STATUS_CODES:
                if res.status_code >= 400:
                    if circuit_key:
                        cb.record_failure(circuit_key)
                    raise PricingFetchError(f"Upstream HTTP {res.status_code} for {url}")
                if circuit_key:
                    cb.record_success(circuit_key)
                return res
            last_exc = PricingFetchError(f"Transient HTTP {res.status_code} for {url}")
            if attempt >= max_attempts:
                if circuit_key:
                    cb.record_failure(circuit_key)
                raise last_exc
        except (httpx.TimeoutException, httpx.ConnectError, httpx.RemoteProtocolError) as exc:
            last_exc = exc
            if attempt >= max_attempts:
                if circuit_key:
                    cb.record_failure(circuit_key)
                raise PricingFetchError(f"Network error fetching {url}: {exc}") from exc

        delay = base_delay * (2 ** (attempt - 1)) + random.uniform(0.0, 0.05)
        await asyncio.sleep(delay)

    if circuit_key:
        cb.record_failure(circuit_key)
    raise PricingFetchError(f"GET retry exhausted for {url}: {last_exc}")


class AssetPricingProvider(ABC):
    """Unified contract for all asset pricing providers."""

    provider_name: str = "base"
    supported_asset_classes: frozenset[str] = frozenset()

    def supports(self, asset: Asset) -> bool:
        return normalize_asset_class(asset.asset_class) in self.supported_asset_classes

    @abstractmethod
    def instrument_key_for(self, asset: Asset) -> str | None:
        """Return a stable global cache key for this asset, or None if unpriceable."""

    @abstractmethod
    async def fetch_quote(self, instrument_key: str, *, asset: Asset | None = None) -> PriceQuote | None:
        """Fetch a positive Decimal PriceQuote or raise PricingFetchError on failure."""
