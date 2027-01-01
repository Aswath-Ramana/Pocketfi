"""Unit tests for asset pricing providers, retry/circuit breaker, and refresh service."""

from __future__ import annotations

import asyncio
import importlib.util
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from app.core.http_client import SimpleCircuitBreaker
from app.models.finance import Asset
from app.models.pricing import AssetPriceCache
from app.services.pricing import (
    AmfiNavProvider,
    CryptoProvider,
    GoldSgbProvider,
    IndianEquityProvider,
    PURITY_FACTORS,
    PriceQuote,
    PricingFetchError,
    get_with_retry,
    parse_amfi_nav_all,
    refresh_all_users_prices,
    refresh_user_asset_prices,
)


SAMPLE_AMFI_TEXT = """Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date

Open Ended Schemes(Equity Scheme - Flexi Cap Fund)
Parag Parikh Mutual Fund
122639;INF879O01027;-;Parag Parikh Flexi Cap Fund - Direct Plan - Growth;82.4567;01-Jan-2027
120503;INF846K01DP8;-;Axis ELSS Tax Saver Fund - Direct Plan - Growth;N.A.;01-Jan-2027
119551;INF209K01YM2;INF209K01YN0;Aditya Birla SL Liquid Fund - Direct - Growth;0.0000;01-Jan-2027
118989;INF174K01LS2;-;HDFC Mid-Cap Opportunities Fund - Direct Plan - Growth;198.1200;02-Jan-2027
"""


class _FakeQuery:
    def __init__(self, rows: list[Any], *, distinct_user_ids: bool = False) -> None:
        self._rows = rows
        self._distinct_user_ids = distinct_user_ids

    def filter(self, *criteria: Any) -> _FakeQuery:
        filtered = self._rows
        for expr in criteria:
            col = expr.left.name
            val = expr.right.value
            filtered = [r for r in filtered if getattr(r, col, None) == val]
        return _FakeQuery(filtered)

    def distinct(self) -> _FakeQuery:
        seen: list[str] = []
        for r in self._rows:
            uid = getattr(r, "user_id", None)
            if uid is not None and uid not in seen:
                seen.append(uid)
        return _FakeQuery([(uid,) for uid in seen], distinct_user_ids=True)

    def all(self) -> list[Any]:
        return list(self._rows)

    def first(self) -> Any | None:
        return self._rows[0] if self._rows else None


class _FakeDB:
    def __init__(self, assets: list[Asset] | None = None, cache: list[AssetPriceCache] | None = None) -> None:
        self.assets: list[Asset] = list(assets or [])
        self.cache: list[AssetPriceCache] = list(cache or [])
        self.committed = False

    def query(self, target: Any) -> _FakeQuery:
        if target is Asset:
            return _FakeQuery(self.assets)
        if target is AssetPriceCache:
            return _FakeQuery(self.cache)
        # Column projection e.g. db.query(Asset.user_id)
        if getattr(target, "class_", None) is Asset:
            return _FakeQuery(self.assets)
        return _FakeQuery([])

    def add(self, obj: Any) -> None:
        if isinstance(obj, AssetPriceCache):
            if obj not in self.cache:
                self.cache.append(obj)
        elif isinstance(obj, Asset):
            if obj not in self.assets:
                self.assets.append(obj)

    def commit(self) -> None:
        self.committed = True


def _make_asset(**kwargs: Any) -> SimpleNamespace:
    defaults = {
        "id": uuid.uuid4(),
        "user_id": "user-1",
        "name": "Test Asset",
        "asset_class": "mutual_fund",
        "current_value": Decimal("0.00"),
        "invested_value": Decimal("1000.00"),
        "units": None,
        "weight_grams": None,
        "purity": None,
        "scheme_code": None,
        "isin": None,
        "symbol": None,
        "currency": "INR",
        "price_source": None,
        "priced_at": None,
        "price_status": "manual",
        "last_valid_price": None,
    }
    defaults.update(kwargs)
    return SimpleNamespace(**defaults)


def test_parse_amfi_nav_all_valid_and_skips_invalid():
    quotes = parse_amfi_nav_all(SAMPLE_AMFI_TEXT)

    # Valid scheme codes and ISINs are indexed
    assert "mf:scheme:122639" in quotes
    assert "mf:isin:INF879O01027" in quotes
    assert "mf:scheme:118989" in quotes

    ppfas = quotes["mf:scheme:122639"]
    assert ppfas.price == Decimal("82.4567")
    assert ppfas.currency == "INR"
    assert ppfas.source == "amfi_nav"
    assert ppfas.status == "fresh"
    assert ppfas.priced_at == datetime(2027, 1, 1, tzinfo=timezone.utc)

    # N.A. and zero-NAV rows are rejected
    assert "mf:scheme:120503" not in quotes
    assert "mf:scheme:119551" not in quotes


def test_gold_sgb_provider_purity_and_assumptions():
    spot = Decimal("8000.00")
    provider = GoldSgbProvider(reference_spot_24k=spot)

    asset_24k = _make_asset(asset_class="gold", purity="24k", weight_grams=Decimal("10"))
    asset_22k = _make_asset(asset_class="physical_gold", purity="22k", weight_grams=Decimal("10"))
    asset_sgb = _make_asset(asset_class="sgb", units=Decimal("5"))

    q24 = asyncio.run(provider.fetch_quote(provider.instrument_key_for(asset_24k), asset=asset_24k))
    q22 = asyncio.run(provider.fetch_quote(provider.instrument_key_for(asset_22k), asset=asset_22k))
    qsgb = asyncio.run(provider.fetch_quote(provider.instrument_key_for(asset_sgb), asset=asset_sgb))

    assert q24 is not None and q24.price == Decimal("8000.0000")
    assert q22 is not None and q22.price == (spot * PURITY_FACTORS["22k"]).quantize(Decimal("0.0001"))
    assert qsgb is not None and qsgb.price == Decimal("8000.0000")

    assert q22.assumptions and "22K" in q22.assumptions and "GST" in q22.assumptions
    assert qsgb.assumptions and "SGB" in qsgb.assumptions and "2.5%" in qsgb.assumptions


def test_indian_equity_provider_mocked_http():
    def handler(request: httpx.Request) -> httpx.Response:
        if "RELIANCE.NS" in str(request.url):
            return httpx.Response(
                200,
                json={
                    "chart": {
                        "result": [
                            {"meta": {"regularMarketPrice": 2950.55, "currency": "INR"}}
                        ]
                    }
                },
            )
        return httpx.Response(200, json={"price": "1520.25", "currency": "INR"})

    transport = httpx.MockTransport(handler)
    async def _run():
        async with httpx.AsyncClient(transport=transport) as client:
            provider = IndianEquityProvider(http_client=client)
            rel = _make_asset(asset_class="equity", symbol="reliance")
            key = provider.instrument_key_for(rel)
            assert key == "eq:RELIANCE.NS"
            q1 = await provider.fetch_quote(key, asset=rel)
            assert q1 is not None and q1.price == Decimal("2950.55")

            infy = _make_asset(asset_class="stock", symbol="INFY.BO")
            key2 = provider.instrument_key_for(infy)
            assert key2 == "eq:INFY.BO"
            q2 = await provider.fetch_quote(key2, asset=infy)
            assert q2 is not None and q2.price == Decimal("1520.25")

    asyncio.run(_run())


def test_crypto_provider_mocked_http():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"bitcoin": {"inr": 8123456.78}})

    async def _run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            provider = CryptoProvider(http_client=client)
            btc = _make_asset(asset_class="crypto", symbol="BTC")
            key = provider.instrument_key_for(btc)
            assert key == "crypto:bitcoin:inr"
            quote = await provider.fetch_quote(key, asset=btc)
            assert quote is not None and quote.price == Decimal("8123456.78")

    asyncio.run(_run())


def test_retry_and_circuit_breaker():
    calls = {"count": 0}
    breaker = SimpleCircuitBreaker(failure_threshold=2, recovery_seconds=60.0)

    def flaky_then_ok(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] == 1:
            return httpx.Response(503, text="temporarily unavailable")
        return httpx.Response(200, text="ok")

    async def _run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(flaky_then_ok)) as client:
            res = await get_with_retry(
                "https://example.test/quote",
                max_attempts=2,
                base_delay=0.01,
                client=client,
                circuit_key="test_cb",
                breaker=breaker,
            )
            assert res.status_code == 200
            assert calls["count"] == 2

        def always_500(request: httpx.Request) -> httpx.Response:
            return httpx.Response(500, text="down")

        async with httpx.AsyncClient(transport=httpx.MockTransport(always_500)) as client:
            for _ in range(2):
                with pytest.raises(PricingFetchError):
                    await get_with_retry(
                        "https://example.test/down",
                        max_attempts=1,
                        base_delay=0.01,
                        client=client,
                        circuit_key="test_cb",
                        breaker=breaker,
                    )
            assert breaker.is_open("test_cb") is True
            with pytest.raises(PricingFetchError, match="Circuit breaker open"):
                await get_with_retry(
                    "https://example.test/down",
                    max_attempts=1,
                    client=client,
                    circuit_key="test_cb",
                    breaker=breaker,
                )

    asyncio.run(_run())


def test_refresh_fresh_then_stale_never_zeroes_last_valid_price():
    mf_asset = _make_asset(
        user_id="u1",
        asset_class="mutual_fund",
        scheme_code="122639",
        units=Decimal("100.0000"),
        current_value=Decimal("7000.00"),
    )
    manual_asset = _make_asset(
        user_id="u1",
        asset_class="real_estate",
        current_value=Decimal("5000000.00"),
        price_status="manual",
    )
    db = _FakeDB(assets=[mf_asset, manual_asset])

    # Wave 1: fresh AMFI refresh succeeds
    amfi = AmfiNavProvider(raw_nav_text=SAMPLE_AMFI_TEXT)
    res1 = asyncio.run(refresh_user_asset_prices(db, "u1", providers=[amfi]))
    assert db.committed is True
    assert res1.updated == 1
    assert res1.stale == 0
    assert res1.failed == 0
    assert res1.skipped == 1
    assert mf_asset.price_status == "fresh"
    assert mf_asset.price_source == "amfi_nav"
    assert mf_asset.last_valid_price == Decimal("82.4567")
    assert mf_asset.current_value == Decimal("8245.67")
    assert manual_asset.price_status == "manual"
    assert len(db.cache) == 1
    assert db.cache[0].price == Decimal("82.4567")

    # Wave 2: provider fails — must NEVER overwrite last_valid_price with 0 or NULL
    class _FailingAmfi(AmfiNavProvider):
        async def fetch_quote(self, instrument_key: str, *, asset: Any | None = None) -> PriceQuote | None:
            raise PricingFetchError("AMFI unreachable")

    res2 = asyncio.run(refresh_user_asset_prices(db, "u1", providers=[_FailingAmfi()]))
    assert res2.updated == 0
    assert res2.stale == 1
    assert res2.failed == 0
    assert len(res2.errors) == 1
    assert mf_asset.price_status == "stale"
    assert mf_asset.last_valid_price == Decimal("82.4567")
    assert mf_asset.current_value == Decimal("8245.67")


def test_refresh_fallback_to_global_cache_when_asset_has_no_last_valid_price():
    cached_entry = AssetPriceCache(
        id=uuid.uuid4(),
        instrument_key="mf:scheme:122639",
        asset_class="mutual_fund",
        price=Decimal("82.4567"),
        currency="INR",
        source="amfi_nav",
        priced_at=datetime(2027, 1, 1, tzinfo=timezone.utc),
        status="fresh",
    )
    new_user_asset = _make_asset(
        user_id="u2",
        asset_class="mutual_fund",
        scheme_code="122639",
        units=Decimal("50.0000"),
        last_valid_price=None,
        current_value=Decimal("0.00"),
    )
    db = _FakeDB(assets=[new_user_asset], cache=[cached_entry])

    class _ZeroQuoteProvider(AmfiNavProvider):
        async def fetch_quote(self, instrument_key: str, *, asset: Any | None = None) -> PriceQuote | None:
            return PriceQuote(
                instrument_key=instrument_key,
                price=Decimal("0"),
                source="amfi_nav",
                currency="INR",
                priced_at=datetime.now(timezone.utc),
            )

    res = asyncio.run(refresh_user_asset_prices(db, "u2", providers=[_ZeroQuoteProvider()]))
    assert res.stale == 1
    assert res.updated == 0
    assert new_user_asset.price_status == "stale"
    assert new_user_asset.last_valid_price == Decimal("82.4567")
    assert new_user_asset.current_value == Decimal("4122.84")


def test_refresh_all_users_prices_aggregates():
    a1 = _make_asset(user_id="u1", asset_class="mutual_fund", scheme_code="122639", units=Decimal("10"))
    a2 = _make_asset(user_id="u2", asset_class="mutual_fund", scheme_code="118989", units=Decimal("2"))
    db = _FakeDB(assets=[a1, a2])

    summary = asyncio.run(refresh_all_users_prices(db, providers=[AmfiNavProvider(raw_nav_text=SAMPLE_AMFI_TEXT)]))
    assert summary["users"] == 2
    assert summary["updated"] == 2
    assert summary["stale"] == 0
    assert summary["failed"] == 0
    assert a1.current_value == Decimal("824.57")
    assert a2.current_value == Decimal("396.24")


def test_migration_revision_chain():
    mig_path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "20270102_0033_asset_pricing_fields.py"
    spec = importlib.util.spec_from_file_location("mig_20270102_0033", mig_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.revision == "20270102_0033"
    assert mod.down_revision == "20270101_0032"
    assert callable(mod.upgrade)
    assert callable(mod.downgrade)
