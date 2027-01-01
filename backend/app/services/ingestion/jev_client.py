"""Ingestion LLM client backed by Groq (replaces Jev TypeSafe HTTP endpoint)."""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import logging
import re
from typing import Any

import httpx

from app.core.config import settings
from app.services.ingestion.jev_import_session import jev_budget_allows_http, jev_record_http_call

logger = logging.getLogger("pocketfi.import.jev_client")

DEFAULT_GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_GROQ_MODEL = "llama-3.1-8b-instant"


def jev_api_url() -> str:
    return DEFAULT_GROQ_API_URL


def jev_model_id() -> str:
    return (getattr(settings, "GROQ_MODEL", "") or DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL


def jev_api_key() -> str:
    return (getattr(settings, "GROQ_API_KEY", "") or "").strip()


_auth_failed_keys: set[str] = set()


def jev_configured() -> bool:
    api_key = jev_api_key()
    return bool(api_key and api_key not in _auth_failed_keys)


def jev_confidence_threshold_high() -> float:
    raw = getattr(settings, "JEV_CONFIDENCE_HIGH", 0.85)
    try:
        return float(raw)
    except (TypeError, ValueError):
        return 0.85


def jev_confidence_threshold_medium() -> float:
    raw = getattr(settings, "JEV_CONFIDENCE_MEDIUM", 0.65)
    try:
        return float(raw)
    except (TypeError, ValueError):
        return 0.65


def jev_confidence_to_band(confidence: float | None) -> str:
    if confidence is None:
        return "REVIEW_REQUIRED"
    if confidence >= jev_confidence_threshold_high():
        return "HIGH"
    if confidence >= jev_confidence_threshold_medium():
        return "MEDIUM"
    return "REVIEW_REQUIRED"


def _sanitize_error_message(raw: str, *, max_len: int = 200) -> str:
    text = re.sub(r"\s+", " ", (raw or "").strip())
    if len(text) > max_len:
        return text[: max_len - 3] + "..."
    return text


def run_jev_async(coro):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(lambda: asyncio.run(coro)).result()


async def jev_systemone(
    *,
    state: str,
    questions: dict[str, Any],
) -> dict[str, Any] | None:
    """Call Groq chat completions with structured JSON output; returns parsed dict or None."""
    api_key = jev_api_key()
    if not api_key or api_key in _auth_failed_keys or not questions:
        return None
    if not jev_budget_allows_http():
        return None
    if not jev_record_http_call():
        return None

    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    system_prompt = (
        "You are a financial statement ingestion classifier. "
        "For each question ID in `questions`, pick the single best `choice` from that question's `criteria` keys "
        "and a `confidence` float between 0.0 and 1.0. "
        'Return ONLY valid JSON matching: {"answers": {"<question_id>": {"type": "choice", "choice": "<key>", "confidence": 0.95}}}.'
    )
    user_payload = json.dumps({"state": state, "questions": questions}, ensure_ascii=False)
    body: dict[str, Any] = {
        "model": jev_model_id(),
        "temperature": 0.0,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_payload},
        ],
    }

    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=5.0)) as client:
        from app.core.http_client import post_with_retry

        try:
            res = await post_with_retry(jev_api_url(), headers=headers, json=body, max_attempts=2, client=client)
        except httpx.HTTPError as exc:
            logger.info("groq ingestion connection error: %s", _sanitize_error_message(str(exc)))
            return None
        if res.status_code != 200:
            if res.status_code in (401, 403):
                _auth_failed_keys.add(api_key)
                logger.warning(
                    "groq ingestion auth failed (%s); disabling Groq fallback until key changes/restart",
                    res.status_code,
                )
            else:
                logger.info("groq ingestion http %s: %s", res.status_code, _sanitize_error_message(res.text))
            return None
        data = res.json()
        if not isinstance(data, dict):
            return None
        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            return None
        content = ((choices[0] or {}).get("message") or {}).get("content")
        if not isinstance(content, str) or not content.strip():
            return None
        try:
            parsed = json.loads(content)
        except json.JSONDecodeError:
            return None
        return parsed if isinstance(parsed, dict) else None


def jev_systemone_sync(**kwargs: Any) -> dict[str, Any] | None:
    return run_jev_async(jev_systemone(**kwargs))


def jev_choice_answer(
    response: dict[str, Any] | None,
    question_id: str,
) -> tuple[str | None, float | None]:
    if not response:
        return None, None
    answers = response.get("answers")
    if not isinstance(answers, dict):
        return None, None
    item = answers.get(question_id)
    if not isinstance(item, dict) or item.get("type") != "choice":
        return None, None
    choice = item.get("choice")
    choice_str = str(choice).strip() if choice is not None else None
    conf_raw = item.get("confidence")
    try:
        conf = float(conf_raw) if conf_raw is not None else None
    except (TypeError, ValueError):
        conf = None
    return choice_str or None, conf


def jev_noul_answer(response: dict[str, Any] | None, question_id: str) -> float | None:
    if not response:
        return None
    answers = response.get("answers")
    if not isinstance(answers, dict):
        return None
    item = answers.get(question_id)
    if not isinstance(item, dict) or item.get("type") != "noul":
        return None
    try:
        return float(item.get("noul"))
    except (TypeError, ValueError):
        return None
