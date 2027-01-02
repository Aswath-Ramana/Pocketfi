from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.database import get_db
from app.core.security import get_current_user
from app.core.entitlements import check_usage_quota, consume_usage_quota, get_entitlements_summary
from app.models.user import Profile
from app.services.admin_billing_service import log_ai_usage
from app.models.events import ArthurAIAuditLog
from app.services.arthur import (
    build_audit_record,
    build_periodic_review,
    policy_check,
    prepare_arthur_pipeline,
)
from app.services.arthur_context_service import ARTHUR_DISCLAIMER
from app.services.llm_service import get_arthur_ai_response

router = APIRouter(prefix="/ai", tags=["Arthur AI Fiduciary Advisor"])


class FounderUpgradeRequest(BaseModel):
    founder_code: str | None = None


@router.get("/review")
def get_periodic_review(
    period: str = Query(default="monthly", pattern="^(daily|weekly|monthly)$"),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return a deterministic, zero-LLM periodic financial review summary."""
    user_id = current_user["user_id"]
    prof = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="User profile not found.")
    try:
        return build_periodic_review(db, user_id, period=period)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/arthur-chat")
async def arthur_chat(
    payload: dict,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    user_text = (
        payload.get("prompt")
        or payload.get("user_message")
        or payload.get("message")
        or ""
    ).strip()
    if not user_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    raw_tone = str(payload.get("tone") or "").strip().lower()
    llm_query = (
        f"[Preferred response tone: encouraging coach]\n{user_text}"
        if raw_tone == "coach"
        else f"[Preferred response tone: concise analyst]\n{user_text}"
        if raw_tone == "analyst"
        else user_text
    )

    purpose = (payload.get("purpose") or "arthur_chat").strip()
    include_transactions = bool(payload.get("include_transactions", True))
    token_budget = payload.get("token_budget")

    def _prepare_context():
        prof = db.query(Profile).filter(Profile.user_id == user_id).first()
        if not prof:
            raise HTTPException(status_code=404, detail="User profile not found.")
        check_usage_quota(db, user_id, "arthur_messages_per_month")
        pipeline_meta = prepare_arthur_pipeline(
            db,
            user_id,
            user_text,
            purpose=purpose,
            include_transactions=include_transactions,
            token_budget=int(token_budget) if token_budget is not None else None,
        )
        return pipeline_meta

    pipeline_meta = await run_in_threadpool(_prepare_context)
    user_context = pipeline_meta["context"]
    fact_pack = pipeline_meta["fact_pack"]
    routing = pipeline_meta["routing"]

    try:
        result = await get_arthur_ai_response(llm_query, user_context)
    except HTTPException as exc:
        def _log_failure():
            log_ai_usage(
                db,
                user_id=user_id,
                scope="arthur_user",
                provider="unknown",
                model=None,
                prompt_tokens=0,
                completion_tokens=0,
                latency_ms=0,
                status="error",
                error_code=f"HTTP_{exc.status_code}",
            )
            audit = build_audit_record(
                user_id=user_id,
                pipeline_meta=pipeline_meta,
                provider="unknown",
                model=None,
                purpose=purpose,
                context_categories=user_context.get("metadata", {}).get("context_categories") or [],
                result_status="failure",
            )
            audit.pop("meta", None)
            audit["response_type"] = "error"
            db.add(ArthurAIAuditLog(**audit))
            db.commit()

        await run_in_threadpool(_log_failure)
        raise exc

    token_usage = result.get("usage") or {}
    proposals = result.get("proposals") or []

    raw_reply = result.get("response") or result.get("reply") or ""
    if not raw_reply.strip():
        raw_reply = (
            f"I could not generate a full answer right now, {user_context['name']}. "
            f"Please try again in a moment.{ARTHUR_DISCLAIMER}"
        )

    grounding_context = {
        **(fact_pack.get("facts") or {}),
        "net_worth": user_context.get("net_worth"),
        "total_assets": user_context.get("total_assets"),
        "total_liabilities": user_context.get("total_liabilities"),
        "monthly_take_home": user_context.get("monthly_take_home"),
        "monthly_surplus": user_context.get("monthly_surplus"),
    }
    policy_result = policy_check(raw_reply, grounding_context, mode="flag")
    reply_text = policy_result["sanitized_text"]

    def _log_success():
        usage_res = consume_usage_quota(db, user_id, "arthur_messages_per_month")
        log_ai_usage(
            db,
            user_id=user_id,
            scope="arthur_user",
            provider=result.get("provider") or "groq",
            model=result.get("model"),
            prompt_tokens=int(token_usage.get("prompt_tokens") or 0),
            completion_tokens=int(token_usage.get("completion_tokens") or 0),
            latency_ms=int(result.get("latency_ms") or 0),
            status="ok",
        )
        audit = build_audit_record(
            user_id=user_id,
            pipeline_meta=pipeline_meta,
            policy_result=policy_result,
            provider=result.get("provider") or "unknown",
            model=result.get("model"),
            purpose=purpose,
            context_categories=user_context.get("metadata", {}).get("context_categories") or [],
            prompt_tokens=int(token_usage.get("prompt_tokens") or 0),
            completion_tokens=int(token_usage.get("completion_tokens") or 0),
            latency_ms=int(result.get("latency_ms") or 0),
            result_status="success",
            fallback_used=bool(result.get("fallback_used")),
            proposal_generated=bool(proposals),
        )
        audit.pop("meta", None)
        db.add(ArthurAIAuditLog(**audit))
        db.commit()
        return usage_res

    usage = await run_in_threadpool(_log_success)

    return {
        "reply": reply_text,
        "response": reply_text,
        "timestamp": datetime.now(),
        "usage": usage,
        "proposals": proposals,
        "prompt_version": user_context.get("metadata", {}).get("prompt_version"),
        "data_categories_used": user_context.get("metadata", {}).get("data_categories_used", []),
        "grounding": {
            "grounded": policy_result["grounded"],
            "checked_count": policy_result["checked_count"],
            "ungrounded_numbers": policy_result["ungrounded_numbers"],
            "policy_violations": policy_result["policy_violations"],
            "fact_pack_hash": pipeline_meta["validation"]["fact_pack_hash"],
            "tools_executed": fact_pack["tools_executed"],
        },
        "model_routing": {
            "route_tier": routing["route_tier"],
            "model_hint": routing["model_hint"],
            "task": routing["task"],
            "max_tokens": routing["max_tokens"],
            "context_token_budget": routing["context_token_budget"],
            "estimated_prompt_tokens": routing["estimated_prompt_tokens"],
            "within_budget": routing["within_budget"],
            "reason": routing["reason"],
            "provider": result.get("provider"),
            "model": result.get("model"),
        },
    }


class ArthurProposalRequest(BaseModel):
    proposal_type: str = "transaction_recategorize"
    transaction_id: str
    changes: dict = {}
    reason: str = ""


@router.post("/proposals")
def create_arthur_proposal(
    payload: ArthurProposalRequest,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Stage a ledger proposal from Arthur — no mutation until user confirms via ledger apply."""
    from app.services.proposal_service import create_ledger_proposal, serialize_proposal

    op = create_ledger_proposal(
        db,
        user_id=current_user["user_id"],
        proposal_type=payload.proposal_type,
        transaction_id=payload.transaction_id,
        changes=payload.changes,
        reason=payload.reason,
        source="arthur",
    )
    db.commit()
    db.refresh(op)
    return serialize_proposal(op)
