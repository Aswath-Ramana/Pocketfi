"""Shared async HTTP pool, bounded exponential-backoff retry, and upstream circuit breaker."""

from __future__ import annotations

import asyncio
import random
import time
from typing import Any

import httpx

_shared_client: httpx.AsyncClient | None = None
_TRANSIENT_STATUS_CODES = {408, 429, 500, 502, 503, 504}


def get_shared_async_client() -> httpx.AsyncClient:
    """Return a process-wide pooled httpx.AsyncClient for FastAPI event-loop requests."""
    global _shared_client
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = httpx.AsyncClient(
            timeout=httpx.Timeout(45.0, connect=5.0),
            limits=httpx.Limits(max_connections=50, max_keepalive_connections=20, keepalive_expiry=30.0),
        )
    return _shared_client


async def close_shared_async_client() -> None:
    """Dispose the shared HTTP pool during FastAPI lifespan shutdown."""
    global _shared_client
    if _shared_client is not None and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = None


async def post_with_retry(
    url: str,
    *,
    json: dict[str, Any],
    headers: dict[str, str] | None = None,
    max_attempts: int = 2,
    base_delay: float = 0.35,
    client: httpx.AsyncClient | None = None,
) -> httpx.Response:
    """POST with bounded exponential backoff + jitter on transient network/5xx/429 responses."""
    http_client = client or get_shared_async_client()
    last_exc: Exception | None = None

    for attempt in range(1, max(1, max_attempts) + 1):
        try:
            res = await http_client.post(url, headers=headers, json=json)
            if res.status_code not in _TRANSIENT_STATUS_CODES or attempt >= max_attempts:
                return res
        except (httpx.TimeoutException, httpx.ConnectError, httpx.RemoteProtocolError) as exc:
            last_exc = exc
            if attempt >= max_attempts:
                raise
        delay = base_delay * (2 ** (attempt - 1)) + random.uniform(0.0, 0.15)
        await asyncio.sleep(delay)

    if last_exc:
        raise last_exc
    raise httpx.ConnectError("HTTP retry exhausted")


class SimpleCircuitBreaker:
    """Lightweight per-provider circuit breaker (trips after N consecutive failures)."""

    def __init__(self, *, failure_threshold: int = 3, recovery_seconds: float = 30.0) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_seconds = recovery_seconds
        self._failures: dict[str, int] = {}
        self._opened_at: dict[str, float] = {}

    def is_open(self, key: str) -> bool:
        opened = self._opened_at.get(key)
        if opened is None:
            return False
        if (time.monotonic() - opened) >= self.recovery_seconds:
            # Half-open: allow probe request
            return False
        return True

    def record_success(self, key: str) -> None:
        self._failures.pop(key, None)
        self._opened_at.pop(key, None)

    def record_failure(self, key: str) -> None:
        count = self._failures.get(key, 0) + 1
        self._failures[key] = count
        if count >= self.failure_threshold:
            self._opened_at[key] = time.monotonic()

    def reset(self) -> None:
        self._failures.clear()
        self._opened_at.clear()


llm_circuit_breaker = SimpleCircuitBreaker(failure_threshold=3, recovery_seconds=30.0)
