"""AMFI NAVAll.txt mutual fund pricing provider."""

from __future__ import annotations

import time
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

AMFI_NAV_ALL_URL = "https://www.amfiindia.com/spages/NAVAll.txt"
_DATE_FORMATS = ("%d-%b-%Y", "%d-%B-%Y", "%Y-%m-%d")


def _parse_amfi_date(raw: str) -> datetime:
    cleaned = raw.strip()
    for fmt in _DATE_FORMATS:
        try:
            dt = datetime.strptime(cleaned, fmt)
            return dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return datetime.now(timezone.utc)


def parse_amfi_nav_all(text: str) -> dict[str, PriceQuote]:
    """Parse AMFI NAVAll.txt rows into a lookup keyed by scheme code and ISIN.

    Expected row format:
        scheme_code;isin_div_payout_or_growth;isin_div_reinvestment;scheme_name;nav;date
    """
    quotes: dict[str, PriceQuote] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or ";" not in line:
            continue
        parts = [p.strip() for p in line.split(";")]
        if len(parts) < 6:
            continue
        scheme_code, isin_growth, isin_reinvest, scheme_name, nav_raw, date_raw = parts[:6]
        if not scheme_code.isdigit():
            continue
        if nav_raw.upper() in {"", "N.A.", "NA", "-"}:
            continue
        try:
            nav = Decimal(nav_raw)
        except InvalidOperation:
            continue
        if nav <= Decimal("0"):
            continue

        priced_at = _parse_amfi_date(date_raw)
        primary_key = f"mf:scheme:{scheme_code}"
        quote = PriceQuote(
            instrument_key=primary_key,
            price=nav,
            source="amfi_nav",
            currency="INR",
            priced_at=priced_at,
            status="fresh",
            assumptions="Latest published AMFI end-of-day NAV per unit.",
            metadata={
                "scheme_code": scheme_code,
                "scheme_name": scheme_name,
                "isin_growth": isin_growth if isin_growth and isin_growth != "-" else None,
                "isin_reinvest": isin_reinvest if isin_reinvest and isin_reinvest != "-" else None,
                "nav_date_raw": date_raw,
            },
        )
        quotes[primary_key] = quote
        for isin in (isin_growth, isin_reinvest):
            if isin and isin != "-" and len(isin) >= 10:
                quotes[f"mf:isin:{isin.upper()}"] = quote
    return quotes


class AmfiNavProvider(AssetPricingProvider):
    """Fetches mutual fund NAVs from AMFI NAVAll.txt with in-memory snapshot caching."""

    provider_name = "amfi_nav"
    supported_asset_classes = frozenset(
        {
            "mutual_fund",
            "mutual_funds",
            "mf",
            "elss",
            "equity_fund",
            "debt_fund",
            "hybrid_fund",
            "index_fund",
            "liquid_fund",
        }
    )

    def __init__(
        self,
        *,
        nav_url: str = AMFI_NAV_ALL_URL,
        http_client: httpx.AsyncClient | None = None,
        raw_nav_text: str | None = None,
        cache_ttl_seconds: float = 1800.0,
        breaker: SimpleCircuitBreaker | None = None,
    ) -> None:
        self.nav_url = nav_url
        self.http_client = http_client
        self.cache_ttl_seconds = cache_ttl_seconds
        self.breaker = breaker
        self._quotes: dict[str, PriceQuote] | None = (
            parse_amfi_nav_all(raw_nav_text) if raw_nav_text is not None else None
        )
        self._cached_at: float = time.monotonic() if self._quotes is not None else 0.0

    def instrument_key_for(self, asset: Asset) -> str | None:
        if asset.scheme_code and asset.scheme_code.strip():
            return f"mf:scheme:{asset.scheme_code.strip()}"
        if asset.isin and asset.isin.strip():
            return f"mf:isin:{asset.isin.strip().upper()}"
        return None

    async def _load_quotes(self) -> dict[str, PriceQuote]:
        now = time.monotonic()
        if self._quotes is not None and (now - self._cached_at) < self.cache_ttl_seconds:
            return self._quotes

        res = await get_with_retry(
            self.nav_url,
            client=self.http_client,
            circuit_key=self.provider_name,
            breaker=self.breaker,
        )
        parsed = parse_amfi_nav_all(res.text)
        if not parsed:
            raise PricingFetchError("AMFI NAVAll.txt response contained no valid NAV rows")
        self._quotes = parsed
        self._cached_at = now
        return parsed

    async def fetch_quote(self, instrument_key: str, *, asset: Asset | None = None) -> PriceQuote | None:
        quotes = await self._load_quotes()
        quote = quotes.get(instrument_key)
        if quote is not None:
            return quote
        # Fallback: try ISIN if scheme_code was passed or vice versa
        if asset is not None and asset.isin:
            return quotes.get(f"mf:isin:{asset.isin.strip().upper()}")
        return None
