"""API key generation, hashing, and per-key sliding-window rate limiting for MCP."""

from __future__ import annotations

import hashlib
import secrets
import threading
import time
from collections import deque

API_KEY_PREFIX = "pf_"
KEY_DISPLAY_PREFIX_LEN = 11  # e.g. "pf_aBcDeFgH"


def hash_api_key(plaintext_key: str) -> str:
    """Return the SHA-256 hex digest for a plaintext MCP API key."""
    return hashlib.sha256(plaintext_key.encode("utf-8")).hexdigest()


def generate_api_key() -> tuple[str, str, str]:
    """Generate a CSPRNG API key with `pf_` prefix.

    Returns ``(plaintext_key, key_prefix, key_hash)``.
    The plaintext key must be returned to the caller ONCE and never stored.
    """
    token = secrets.token_urlsafe(32)
    plaintext = f"{API_KEY_PREFIX}{token}"
    key_prefix = plaintext[:KEY_DISPLAY_PREFIX_LEN]
    key_hash = hash_api_key(plaintext)
    return plaintext, key_prefix, key_hash


class SlidingWindowRateLimiter:
    """Thread-safe in-memory per-key sliding-window rate limiter (60-second window)."""

    def __init__(self, window_seconds: float = 60.0) -> None:
        self._window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key_id: str, limit: int, now: float | None = None) -> tuple[bool, int]:
        """Record a hit for ``key_id`` if under ``limit`` within the sliding window.

        Returns ``(allowed, retry_after_seconds)``.
        """
        effective_limit = max(1, int(limit))
        ts = time.monotonic() if now is None else float(now)
        cutoff = ts - self._window_seconds

        with self._lock:
            bucket = self._buckets.setdefault(key_id, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= effective_limit:
                retry_after = max(1, int(self._window_seconds - (ts - bucket[0])) + 1)
                return False, retry_after
            bucket.append(ts)
            return True, 0

    def reset(self, key_id: str | None = None) -> None:
        """Clear rate-limit history (for tests or key revocation)."""
        with self._lock:
            if key_id is None:
                self._buckets.clear()
            else:
                self._buckets.pop(key_id, None)


mcp_rate_limiter = SlidingWindowRateLimiter(window_seconds=60.0)
