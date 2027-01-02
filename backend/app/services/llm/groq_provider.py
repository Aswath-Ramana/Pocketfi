from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException

from app.core.config import settings
from app.core.http_client import post_with_retry
from app.core.observability import metrics_registry
from app.services.llm.llm_provider import LLMProvider
from app.services.llm_service import GROQ_CHAT_URL, GROQ_MODELS, _sanitize_error_message

_rate_limit_lock = threading.Lock()
_LATEST_GROQ_RATE_LIMITS: dict[str, Any] = {}


def _to_int_or_none(val: str | None) -> int | None:
    if val is None or val == "":
        return None
    try:
        return int(val)
    except ValueError:
        return None


def record_groq_rate_limits(headers: Any, *, model: str | None = None) -> dict[str, Any]:
    """Capture Groq x-ratelimit-* headers into an in-memory snapshot (no secrets stored)."""
    limit_req = _to_int_or_none(headers.get("x-ratelimit-limit-requests"))
    rem_req = _to_int_or_none(headers.get("x-ratelimit-remaining-requests"))
    reset_req = headers.get("x-ratelimit-reset-requests")
    limit_tok = _to_int_or_none(headers.get("x-ratelimit-limit-tokens"))
    rem_tok = _to_int_or_none(headers.get("x-ratelimit-remaining-tokens"))
    reset_tok = headers.get("x-ratelimit-reset-tokens")

    if all(v is None for v in (limit_req, rem_req, limit_tok, rem_tok, reset_req, reset_tok)):
        return get_latest_groq_rate_limits()

    snapshot = {
        "provider": "groq",
        "model": model,
        "limit_requests": limit_req,
        "remaining_requests": rem_req,
        "reset_requests": reset_req,
        "limit_tokens": limit_tok,
        "remaining_tokens": rem_tok,
        "reset_tokens": reset_tok,
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }
    with _rate_limit_lock:
        _LATEST_GROQ_RATE_LIMITS.clear()
        _LATEST_GROQ_RATE_LIMITS.update(snapshot)
    return dict(snapshot)


def get_latest_groq_rate_limits() -> dict[str, Any]:
    """Return the most recently captured Groq rate-limit header snapshot."""
    with _rate_limit_lock:
        return dict(_LATEST_GROQ_RATE_LIMITS)


class GroqProvider(LLMProvider):
    name = "groq"

    async def complete(self, *, system: str, user: str, temperature: float = 0.6, max_tokens: int = 1024) -> dict:
        if not settings.GROQ_API_KEY:
            raise HTTPException(status_code=503, detail="Groq provider is not configured.")

        headers = {"Authorization": f"Bearer {settings.GROQ_API_KEY}", "Content-Type": "application/json"}
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        last_error = "unknown"
        start = time.time()

        for model in GROQ_MODELS:
            res = await post_with_retry(
                GROQ_CHAT_URL,
                headers=headers,
                json={"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens},
                max_attempts=2,
            )
            record_groq_rate_limits(res.headers, model=model)
            if res.status_code != 200:
                last_error = _sanitize_error_message(res.text)
                continue
            data = res.json()
            content = data.get("choices", [{}])[0].get("message", {}).get("content", "").strip()
            if not content:
                continue
            usage = data.get("usage") or {}
            duration = time.time() - start
            metrics_registry.observe_histogram(
                "arthur_request_duration_seconds", value=duration, labels={"provider": "groq", "model": model}
            )
            return {
                "content": content,
                "model": model,
                "usage": {
                    "prompt_tokens": int(usage.get("prompt_tokens") or 0),
                    "completion_tokens": int(usage.get("completion_tokens") or 0),
                    "total_tokens": int(usage.get("total_tokens") or 0),
                },
            }

        raise HTTPException(status_code=502, detail=f"Groq provider failed: {last_error}")
