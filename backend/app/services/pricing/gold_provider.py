"""Domestic gold and Sovereign Gold Bond (SGB) pricing provider."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import httpx

from app.core.http_client import SimpleCircuitBreaker
from app.models.finance import Asset
from app.services.pricing.base import (
    AssetPricingProvider,
    PriceQuote,
    PricingFetchError,
    get_with_retry,
    normalize_asset_class,
)

PURITY_FACTORS: dict[str, Decimal] = {
    "24k": Decimal("1.0000"),
    "999": Decimal("1.0000"),
    "sgb": Decimal("1.0000"),
    "22k": Decimal("0.9167"),
    "916": Decimal("0.9167"),
    "18k": Decimal("0.7500"),
    "750": Decimal("0.7500"),
    "14k": Decimal("0.5833"),
}

_FOUR_DP = Decimal("0.0001")


def resolve_gold_purity(asset: Asset | None) -> str:
    if asset is None:
        return "24k"
    asset_cls = normalize_asset_class(asset.asset_class)
    if asset_cls in {"sgb", "sovereign_gold_bond"}:
        return "sgb"
    raw = (asset.purity or "").strip().lower().replace(" ", "").replace("ct", "k")
    if raw in PURITY_FACTORS:
        return raw
    if "22" in raw:
        return "22k"
    if "18" in raw:
        return "18k"
    if "14" in raw:
        return "14k"
    if "sgb" in raw:
        return "sgb"
    return "24k"


def build_gold_assumptions(purity_key: str) -> str:
    factor = PURITY_FACTORS.get(purity_key, Decimal("1.0000"))
    if purity_key == "sgb":
        return (
            "SGB valued at 24K domestic gold spot equivalent per gram (1.0000x); "
            "excludes accrued 2.5% annual coupon and secondary-market premium/discount."
        )
    return (
        f"{purity_key.upper()} gold valued at {factor}x 24K domestic spot INR/gram; "
        "excludes making charges, wastage, and GST."
    )


class GoldSgbProvider(AssetPricingProvider):
    """Values physical gold, digital gold, and SGBs in INR per gram with explicit assumptions."""

    provider_name = "gold_sgb"
    supported_asset_classes = frozenset(
        {
            "gold",
            "sgb",
            "sovereign_gold_bond",
            "physical_gold",
            "digital_gold",
            "gold_etf",
        }
    )

    def __init__(
        self,
        *,
        spot_url: str | None = None,
        reference_spot_24k: Decimal | None = None,
        http_client: httpx.AsyncClient | None = None,
        breaker: SimpleCircuitBreaker | None = None,
    ) -> None:
        self.spot_url = spot_url
        self.reference_spot_24k = reference_spot_24k
        self.http_client = http_client
        self.breaker = breaker

    def instrument_key_for(self, asset: Asset) -> str | None:
        purity_key = resolve_gold_purity(asset)
        return f"gold:inr_per_g:{purity_key}"

    async def _fetch_spot_24k(self) -> Decimal:
        if self.reference_spot_24k is not None:
            if self.reference_spot_24k <= Decimal("0"):
                raise PricingFetchError("Configured 24K gold reference spot must be positive")
            return self.reference_spot_24k

        if not self.spot_url:
            raise PricingFetchError("No gold spot URL or reference 24K spot configured")

        res = await get_with_retry(
            self.spot_url,
            client=self.http_client,
            circuit_key=self.provider_name,
            breaker=self.breaker,
        )
        try:
            payload = res.json()
        except ValueError as exc:
            raise PricingFetchError("Invalid JSON payload from gold spot endpoint") from exc

        raw_price = None
        if isinstance(payload, dict):
            raw_price = payload.get("price_per_gram_24k") or payload.get("price")
        if raw_price is None:
            raise PricingFetchError("Gold spot response missing price_per_gram_24k / price")
        try:
            spot = Decimal(str(raw_price))
        except InvalidOperation as exc:
            raise PricingFetchError(f"Invalid gold spot price: {raw_price}") from exc
        if spot <= Decimal("0"):
            raise PricingFetchError("Gold spot price must be positive")
        return spot

    async def fetch_quote(self, instrument_key: str, *, asset: Asset | None = None) -> PriceQuote | None:
        purity_key = instrument_key.rsplit(":", 1)[-1].lower()
        if purity_key not in PURITY_FACTORS:
            purity_key = resolve_gold_purity(asset)

        spot_24k = await self._fetch_spot_24k()
        factor = PURITY_FACTORS[purity_key]
        unit_price = (spot_24k * factor).quantize(_FOUR_DP, rounding=ROUND_HALF_UP)
        if unit_price <= Decimal("0"):
            raise PricingFetchError("Computed gold unit price is non-positive")

        return PriceQuote(
            instrument_key=f"gold:inr_per_g:{purity_key}",
            price=unit_price,
            source=self.provider_name,
            currency="INR",
            priced_at=datetime.now(timezone.utc),
            status="fresh",
            assumptions=build_gold_assumptions(purity_key),
            metadata={
                "purity": purity_key,
                "purity_factor": str(factor),
                "spot_24k_inr_per_gram": str(spot_24k),
                "unit": "per_gram",
            },
        )
