"""AI & Token Observability + sanitized LLM key canary endpoints."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.admin_auth import record_admin_audit, require_admin
from app.core.config import settings
from app.core.database import get_db
from app.models.billing import AIUsageLog
from app.models.user import Profile
from app.services.llm.groq_provider import get_latest_groq_rate_limits, record_groq_rate_limits

router = APIRouter()


@router.get("/ai-usage")
def get_ai_usage(
    days: int = Query(30, ge=1, le=90),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Aggregate Arthur AI calls, tokens, INR cost, error rate, and top 10 heavy users."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    logs = db.query(AIUsageLog).filter(AIUsageLog.created_at >= cutoff).all()
    total_calls = len(logs)
    error_calls = sum(1 for r in logs if (r.status or "ok").lower() != "ok")
    total_tokens = sum(int(r.total_tokens or 0) for r in logs)
    total_cost_inr = round(sum(float(r.estimated_cost_inr or 0) for r in logs), 4)
    avg_latency_ms = round(
        sum(int(r.latency_ms or 0) for r in logs) / total_calls, 1
    ) if total_calls else 0.0
    error_rate_pct = round((error_calls / total_calls) * 100, 2) if total_calls else 0.0

    # Daily series
    day_keys = [(now - timedelta(days=i)).date().isoformat() for i in range(days - 1, -1, -1)]
    by_day = {k: {"date": k, "label": k[5:], "calls": 0, "tokens": 0, "cost_inr": 0.0, "errors": 0} for k in day_keys}
    by_provider: dict[str, dict[str, float | int]] = {}
    user_totals: dict[str, dict[str, float | int]] = {}

    for r in logs:
        dk = r.created_at.date().isoformat() if r.created_at else None
        if dk and dk in by_day:
            by_day[dk]["calls"] += 1
            by_day[dk]["tokens"] += int(r.total_tokens or 0)
            by_day[dk]["cost_inr"] = round(float(by_day[dk]["cost_inr"]) + float(r.estimated_cost_inr or 0), 4)
            if (r.status or "ok").lower() != "ok":
                by_day[dk]["errors"] += 1

        prov = (r.provider or "groq").lower()
        if prov not in by_provider:
            by_provider[prov] = {"calls": 0, "tokens": 0, "cost_inr": 0.0, "errors": 0}
        by_provider[prov]["calls"] = int(by_provider[prov]["calls"]) + 1
        by_provider[prov]["tokens"] = int(by_provider[prov]["tokens"]) + int(r.total_tokens or 0)
        by_provider[prov]["cost_inr"] = round(float(by_provider[prov]["cost_inr"]) + float(r.estimated_cost_inr or 0), 4)
        if (r.status or "ok").lower() != "ok":
            by_provider[prov]["errors"] = int(by_provider[prov]["errors"]) + 1

        if r.user_id:
            if r.user_id not in user_totals:
                user_totals[r.user_id] = {"calls": 0, "tokens": 0, "cost_inr": 0.0}
            user_totals[r.user_id]["calls"] = int(user_totals[r.user_id]["calls"]) + 1
            user_totals[r.user_id]["tokens"] = int(user_totals[r.user_id]["tokens"]) + int(r.total_tokens or 0)
            user_totals[r.user_id]["cost_inr"] = round(float(user_totals[r.user_id]["cost_inr"]) + float(r.estimated_cost_inr or 0), 4)

    profiles = {p.user_id: p for p in db.query(Profile).all()}
    top_users = sorted(
        [
            {
                "user_id": uid,
                "email": profiles[uid].email if uid in profiles else uid,
                "name": profiles[uid].name if uid in profiles else "Unknown",
                "calls": stats["calls"],
                "tokens": stats["tokens"],
                "cost_inr": stats["cost_inr"],
            }
            for uid, stats in user_totals.items()
        ],
        key=lambda x: x["tokens"],
        reverse=True,
    )[:10]

    return {
        "days": days,
        "summary": {
            "total_calls": total_calls,
            "error_calls": error_calls,
            "error_rate_pct": error_rate_pct,
            "total_tokens": total_tokens,
            "total_cost_inr": total_cost_inr,
            "avg_latency_ms": avg_latency_ms,
        },
        "daily": list(by_day.values()),
        "by_provider": by_provider,
        "top_users": top_users,
        "groq_rate_limits": get_latest_groq_rate_limits() or None,
    }


@router.post("/ai/test-provider")
async def test_llm_provider(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Live canary check for Groq & Gemini API keys — NEVER leaks key values."""
    results: list[dict[str, object]] = []

    # Groq check
    if settings.GROQ_API_KEY:
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    "https://api.groq.com/openai/v1/models",
                    headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                )
            record_groq_rate_limits(resp.headers, model=settings.GROQ_MODEL)
            latency = int((time.perf_counter() - t0) * 1000)
            results.append(
                {
                    "provider": "groq",
                    "configured": True,
                    "status": "ok" if resp.status_code == 200 else "failed",
                    "http_status": resp.status_code,
                    "latency_ms": latency,
                    "model": settings.GROQ_MODEL,
                }
            )
        except Exception as exc:
            latency = int((time.perf_counter() - t0) * 1000)
            results.append(
                {
                    "provider": "groq",
                    "configured": True,
                    "status": "failed",
                    "error": exc.__class__.__name__,
                    "latency_ms": latency,
                }
            )
    else:
        results.append({"provider": "groq", "configured": False, "status": "not_configured", "latency_ms": 0})

    # Gemini check
    if settings.GEMINI_API_KEY:
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    params={"key": settings.GEMINI_API_KEY},
                )
            latency = int((time.perf_counter() - t0) * 1000)
            results.append(
                {
                    "provider": "gemini",
                    "configured": True,
                    "status": "ok" if resp.status_code == 200 else "failed",
                    "http_status": resp.status_code,
                    "latency_ms": latency,
                }
            )
        except Exception as exc:
            latency = int((time.perf_counter() - t0) * 1000)
            results.append(
                {
                    "provider": "gemini",
                    "configured": True,
                    "status": "failed",
                    "error": exc.__class__.__name__,
                    "latency_ms": latency,
                }
            )
    else:
        results.append({"provider": "gemini", "configured": False, "status": "not_configured", "latency_ms": 0})

    record_admin_audit(
        db,
        admin_user=current_user,
        action="AI_CANARY_TEST",
        target_type="llm_provider",
        target_id="groq_gemini",
        diff_note={"results": [{k: v for k, v in r.items() if k != "error"} for r in results]},
    )
    db.commit()

    return {"checked_at": datetime.now(timezone.utc).isoformat(), "providers": results}
