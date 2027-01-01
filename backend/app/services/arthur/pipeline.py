"""Deterministic-backend-first orchestration pipeline for Arthur AI.

Stages:
1. classify_intent
2. retrieve_context
3. run_deterministic_tools
4. validate_facts
5. route_model
6. policy_check
7. build_audit_record
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from sqlalchemy.orm import Session

from app.models.user import Profile
from app.services.arthur.policy import enforce_grounding_policy
from app.services.arthur.tools import execute_tools
from app.services.financial_context_service import build_canonical_financial_context
from app.services.privacy_service import read_preferences

INTENT_TOOL_MAP: dict[str, list[str]] = {
    "overview": ["overview_summary", "cashflow_summary"],
    "spending": ["spending_analysis", "cashflow_summary"],
    "portfolio": ["portfolio_summary", "overview_summary"],
    "debt": ["debt_summary", "cashflow_summary"],
    "fire_planning": ["fire_summary", "overview_summary", "goal_summary"],
    "goals": ["goal_summary", "overview_summary"],
    "cashflow": ["cashflow_summary", "spending_analysis"],
    "alerts": ["alerts_summary", "overview_summary"],
    "comprehensive": [
        "overview_summary",
        "spending_analysis",
        "portfolio_summary",
        "debt_summary",
        "fire_summary",
        "goal_summary",
        "cashflow_summary",
        "alerts_summary",
    ],
}

_MUTATION_KEYWORDS = re.compile(
    r"\b(add|create|record|log|delete|remove|update|edit|change|recategorize|transfer|adjust|move)\b",
    re.IGNORECASE,
)

_INTENT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("fire_planning", re.compile(r"\b(fire|retire|retirement|corpus|swr|financial independence|coast fire)\b", re.I)),
    ("debt", re.compile(r"\b(debt|loan|emi|mortgage|interest rate|prepay|prepayment|credit card)\b", re.I)),
    ("portfolio", re.compile(r"\b(portfolio|holding|stock|mutual fund|equity|allocation|asset|return|unrealized)\b", re.I)),
    ("goals", re.compile(r"\b(goal|milestone|target|sip|saving for|education|house)\b", re.I)),
    ("spending", re.compile(r"\b(spend|spending|expense|budget|category|dining|grocery|overspend)\b", re.I)),
    ("cashflow", re.compile(r"\b(cash\s*flow|income|salary|surplus|savings rate|inflow|outflow)\b", re.I)),
    ("alerts", re.compile(r"\b(alert|issue|fix|stale|uncategorized|warning|risk|emergency fund)\b", re.I)),
    ("overview", re.compile(r"\b(overview|summary|net worth|health score|status|snapshot|how am i doing)\b", re.I)),
]

FAST_TOKEN_BUDGET = 2500
REASONING_TOKEN_BUDGET = 6000
FAST_MAX_OUTPUT_TOKENS = 512
REASONING_MAX_OUTPUT_TOKENS = 1200


def classify_intent(prompt: str) -> dict[str, Any]:
    """Classify user query into intent, complexity tier, and required read-only tools."""
    text = (prompt or "").strip()
    matched_intents: list[str] = []
    for intent, pattern in _INTENT_PATTERNS:
        if pattern.search(text):
            matched_intents.append(intent)

    if len(matched_intents) >= 3 or re.search(r"\b(full review|comprehensive|everything|compare|scenario|strategy|optimize|plan)\b", text, re.I):
        primary_intent = "comprehensive" if len(matched_intents) >= 3 else (matched_intents[0] if matched_intents else "overview")
        complexity = "complex"
    elif matched_intents:
        primary_intent = matched_intents[0]
        complexity = "complex" if primary_intent in {"fire_planning", "debt", "portfolio"} else "routine"
    else:
        primary_intent = "overview"
        complexity = "routine"

    required_tools: list[str] = []
    if primary_intent == "comprehensive":
        required_tools = list(INTENT_TOOL_MAP["comprehensive"])
    else:
        for intent in matched_intents or [primary_intent]:
            for tool in INTENT_TOOL_MAP.get(intent, []):
                if tool not in required_tools:
                    required_tools.append(tool)

    if not required_tools:
        required_tools = list(INTENT_TOOL_MAP["overview"])

    return {
        "intent": primary_intent,
        "matched_intents": matched_intents or [primary_intent],
        "complexity": complexity,
        "required_tools": required_tools,
        "is_mutation_request": bool(_MUTATION_KEYWORDS.search(text)),
    }


def retrieve_context(
    db: Session,
    user_id: str,
    *,
    purpose: str = "arthur_chat",
    include_transactions: bool = True,
) -> dict[str, Any]:
    """Load privacy-filtered canonical financial context for a single user."""
    prof = db.query(Profile).filter(Profile.user_id == user_id).first()
    ctx = build_canonical_financial_context(
        db,
        user_id,
        purpose=purpose,
        include_transactions=include_transactions,
    )
    prefs = read_preferences(getattr(prof, "privacy_preferences", None)) if prof else {}
    if not prefs.get("personalized_insights", True):
        ctx.pop("financial_intelligence", None)
    if not prefs.get("arthur_ledger_context", True):
        ctx["recent_transactions"] = []
        ctx["budgets"] = []
        ctx["accounts"] = []
        ctx["goals"] = []
        ctx["top_expense_categories"] = []
        ctx.pop("financial_intelligence", None)
    return ctx


def run_deterministic_tools(
    db: Session,
    user_id: str,
    tool_names: list[str],
) -> dict[str, Any]:
    """Execute read-only deterministic intelligence tools and return a fact pack."""
    tool_outputs = execute_tools(db, user_id, tool_names)
    return {
        "tools_executed": list(tool_outputs.keys()),
        "facts": tool_outputs,
    }


def validate_facts(fact_pack: dict[str, Any]) -> dict[str, Any]:
    """Validate deterministic fact pack structure, note missing data gaps, and hash contents."""
    facts = fact_pack.get("facts") or {}
    missing_fields: list[str] = []
    numeric_fact_count = 0

    def _count_numerics(node: Any) -> None:
        nonlocal numeric_fact_count
        if isinstance(node, bool) or node is None:
            return
        if isinstance(node, (int, float)):
            numeric_fact_count += 1
            return
        if isinstance(node, dict):
            for v in node.values():
                _count_numerics(v)
        elif isinstance(node, list):
            for item in node:
                _count_numerics(item)

    _count_numerics(facts)

    overview = facts.get("overview_summary")
    if isinstance(overview, dict):
        if not overview.get("monthly_inflows"):
            missing_fields.append("monthly_inflows")
        if not overview.get("total_assets"):
            missing_fields.append("total_assets")

    serialized = json.dumps(facts, sort_keys=True, default=str)
    fact_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()[:16]

    return {
        "valid": True,
        "tools_executed": fact_pack.get("tools_executed") or [],
        "numeric_fact_count": numeric_fact_count,
        "missing_fields": missing_fields,
        "fact_pack_hash": fact_hash,
        "deterministic": True,
    }


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


def route_model(
    intent_info: dict[str, Any],
    fact_pack: dict[str, Any],
    *,
    token_budget: int | None = None,
) -> dict[str, Any]:
    """Route routine queries to a fast model and complex scenarios to a reasoning model."""
    complexity = intent_info.get("complexity") or "routine"
    tools_count = len(fact_pack.get("tools_executed") or [])
    is_complex = complexity == "complex" or tools_count >= 3

    if is_complex:
        route_tier = "reasoning"
        task = "complex_explanation"
        model_hint = "reasoning"
        default_budget = REASONING_TOKEN_BUDGET
        max_output_tokens = REASONING_MAX_OUTPUT_TOKENS
        reason = "complex_multi_factor_query" if tools_count >= 3 else f"complex_intent:{intent_info.get('intent')}"
    else:
        route_tier = "fast"
        task = "quick"
        model_hint = "fast"
        default_budget = FAST_TOKEN_BUDGET
        max_output_tokens = FAST_MAX_OUTPUT_TOKENS
        reason = f"routine_intent:{intent_info.get('intent')}"

    budget = int(token_budget) if token_budget is not None and token_budget > 0 else default_budget
    fact_text = json.dumps(fact_pack.get("facts") or {}, default=str)
    estimated_prompt_tokens = _estimate_tokens(fact_text) + 400
    within_budget = estimated_prompt_tokens <= budget

    return {
        "route_tier": route_tier,
        "task": task,
        "model_hint": model_hint,
        "max_tokens": max_output_tokens,
        "context_token_budget": budget,
        "estimated_prompt_tokens": estimated_prompt_tokens,
        "within_budget": within_budget,
        "reason": reason,
    }


def policy_check(
    reply_text: str,
    fact_pack: dict[str, Any],
    *,
    mode: str = "flag",
) -> dict[str, Any]:
    """Check numeric grounding and SEBI compliance against the deterministic fact pack."""
    return enforce_grounding_policy(reply_text, fact_pack, mode=mode)


def build_audit_record(
    *,
    user_id: str,
    pipeline_meta: dict[str, Any],
    policy_result: dict[str, Any] | None = None,
    provider: str = "unknown",
    model: str | None = None,
    purpose: str = "arthur_chat",
    context_categories: list[str] | None = None,
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    latency_ms: int = 0,
    result_status: str = "success",
    fallback_used: bool = False,
    proposal_generated: bool = False,
) -> dict[str, Any]:
    """Construct an audit log record dict compatible with ArthurAIAuditLog."""
    return {
        "user_id": user_id,
        "provider": provider,
        "model": model,
        "purpose": purpose,
        "context_categories": ",".join(context_categories or []),
        "prompt_tokens": int(prompt_tokens),
        "completion_tokens": int(completion_tokens),
        "latency_ms": int(latency_ms),
        "result_status": result_status,
        "fallback_used": bool(fallback_used),
        "proposal_generated": bool(proposal_generated),
        "response_type": "proposal" if proposal_generated else "answer",
        "meta": {
            "intent": (pipeline_meta.get("intent") or {}).get("intent"),
            "route_tier": (pipeline_meta.get("routing") or {}).get("route_tier"),
            "fact_pack_hash": (pipeline_meta.get("validation") or {}).get("fact_pack_hash"),
            "grounded": (policy_result or {}).get("grounded"),
            "ungrounded_numbers": (policy_result or {}).get("ungrounded_numbers") or [],
        },
    }


def prepare_arthur_pipeline(
    db: Session,
    user_id: str,
    prompt: str,
    *,
    purpose: str = "arthur_chat",
    include_transactions: bool = True,
    token_budget: int | None = None,
) -> dict[str, Any]:
    """Run deterministic pre-LLM stages (1–5) of the Arthur orchestration pipeline."""
    intent_info = classify_intent(prompt)
    user_context = retrieve_context(
        db,
        user_id,
        purpose=purpose,
        include_transactions=include_transactions,
    )
    fact_pack = run_deterministic_tools(db, user_id, intent_info["required_tools"])
    validation = validate_facts(fact_pack)
    routing = route_model(intent_info, fact_pack, token_budget=token_budget)

    # Attach compact deterministic fact pack metadata to context so prompt grounding sees it
    user_context["deterministic_fact_pack"] = fact_pack["facts"]
    user_context["metadata"] = {
        **(user_context.get("metadata") or {}),
        "intent": intent_info["intent"],
        "route_tier": routing["route_tier"],
        "fact_pack_hash": validation["fact_pack_hash"],
        "tools_executed": fact_pack["tools_executed"],
    }

    return {
        "intent": intent_info,
        "context": user_context,
        "fact_pack": fact_pack,
        "validation": validation,
        "routing": routing,
    }
