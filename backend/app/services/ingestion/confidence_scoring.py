"""Per-field confidence scoring and review threshold engine (Phase 3)."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field

FieldBand = Literal["HIGH", "MEDIUM", "LOW"]

HIGH_THRESHOLD = 0.95
MEDIUM_THRESHOLD = 0.75


def score_to_band(score: float) -> FieldBand:
    if score >= HIGH_THRESHOLD:
        return "HIGH"
    if score >= MEDIUM_THRESHOLD:
        return "MEDIUM"
    return "LOW"


class FieldConfidenceReport(BaseModel):
    scores: dict[str, float] = Field(default_factory=dict)
    bands: dict[str, FieldBand] = Field(default_factory=dict)
    overall_score: float = 0.0
    overall_band: FieldBand = "LOW"
    hard_validation_passed: bool = True
    hard_validation_errors: list[str] = Field(default_factory=list)
    requires_review: bool = False
    review_reasons: list[str] = Field(default_factory=list)


def _nature_score(nature_blob: dict[str, Any] | None, *, tx_type: str, transfer_blob: dict[str, Any] | None) -> float:
    if transfer_blob and transfer_blob.get("status") == "paired":
        q = str(transfer_blob.get("match_quality") or "")
        return 0.99 if q == "EXACT_TRANSFER_MATCH" else 0.90

    if not nature_blob:
        return 0.80 if tx_type in ("expense", "income") else 0.65

    nature_val = str(nature_blob.get("nature") or "UNKNOWN")
    band = str(nature_blob.get("confidence") or "REVIEW_REQUIRED")
    requires_rev = bool(nature_blob.get("requires_review"))
    evidence = nature_blob.get("evidence") or []

    if nature_val == "UNKNOWN":
        return 0.50
    if requires_rev:
        return 0.68
    if "explicit_raw_direction" in evidence or "explicit_raw_direction_consumer_category" in evidence:
        return 0.99
    if band == "HIGH":
        return 0.98
    if band == "MEDIUM":
        return 0.88
    return 0.70


def _taxonomy_scores(
    taxonomy_blob: dict[str, Any] | None,
    *,
    tx_type: str,
    category: str | None,
    subcategory: str | None,
) -> tuple[float, float]:
    if tx_type == "transfer":
        has_target = bool(category and category != "Transfer")
        score = 0.96 if has_target else 0.86
        return score, score

    if not taxonomy_blob:
        return (0.75, 0.70) if category and category != "Other" else (0.50, 0.50)

    src = str(taxonomy_blob.get("classification_source") or "fallback")
    band = str(taxonomy_blob.get("confidence") or "REVIEW_REQUIRED")
    requires_rev = bool(taxonomy_blob.get("requires_review"))

    source_scores: dict[str, tuple[float, float]] = {
        "user_override": (0.99, 0.99),
        "user_categorization_rule": (0.99, 0.98),
        "user_merchant_rule": (0.98, 0.96),
        "trusted_merchant_mapping": (0.98, 0.96),
        "statement_column": (0.97, 0.95) if band == "HIGH" else (0.88, 0.85),
        "deterministic_narration": (0.90, 0.88),
        "local_decision_model": (0.91, 0.89) if band == "HIGH" else (0.82, 0.80),
        "jev": (0.86, 0.84) if band == "HIGH" else (0.78, 0.76),
        "jev_batch": (0.86, 0.84) if band == "HIGH" else (0.78, 0.76),
    }

    if src in source_scores and not requires_rev:
        cat_s, sub_s = source_scores[src]
        if not subcategory:
            sub_s = min(sub_s, 0.75)
        return cat_s, sub_s

    if requires_rev or src in ("fallback", "pending_batch"):
        return 0.45, 0.45

    return (0.85, 0.82) if band in ("HIGH", "MEDIUM") else (0.60, 0.58)


def compute_row_field_confidence(
    *,
    parsed_date: date | None,
    raw_date: str,
    amount: float,
    description: str,
    merchant_norm_blob: dict[str, Any] | None,
    source_account: str,
    matched_existing_account: bool,
    tx_type: str,
    nature_blob: dict[str, Any] | None,
    taxonomy_blob: dict[str, Any] | None,
    category: str | None,
    subcategory: str | None,
    transfer_blob: dict[str, Any] | None = None,
) -> FieldConfidenceReport:
    """
    Compute independent confidence scores per field.
    Hard validation failures (missing/invalid date or non-positive amount) always force LOW + review.
    """
    hard_errors: list[str] = []
    review_reasons: list[str] = []

    # 1. Date confidence + hard validation
    if parsed_date is None or not (raw_date or "").strip():
        date_score = 0.0
        hard_errors.append("invalid_or_missing_date")
    else:
        date_score = 0.99

    # 2. Amount confidence + hard validation
    if amount is None or amount <= 0:
        amount_score = 0.0
        hard_errors.append("non_positive_or_missing_amount")
    else:
        amount_score = 0.99

    # 3. Description / merchant confidence
    m_conf = str((merchant_norm_blob or {}).get("confidence") or "")
    if m_conf == "HIGH":
        desc_score = 0.99
    elif (description or "").strip():
        desc_score = 0.95 if len(description.strip()) >= 3 else 0.85
    else:
        desc_score = 0.55
        review_reasons.append("missing_description")

    # 4. Account confidence (independent of nature/category!)
    src_clean = (source_account or "").strip()
    if matched_existing_account:
        acct_score = 0.98
    elif src_clean and src_clean != "Cash Account":
        acct_score = 0.88
    else:
        acct_score = 0.70

    # 5. Nature confidence
    nat_score = _nature_score(nature_blob, tx_type=tx_type, transfer_blob=transfer_blob)
    if nat_score < MEDIUM_THRESHOLD:
        review_reasons.append("uncertain_transaction_nature")

    # 6. Category & subcategory confidence
    cat_score, sub_score = _taxonomy_scores(
        taxonomy_blob,
        tx_type=tx_type,
        category=category,
        subcategory=subcategory,
    )
    if tx_type != "transfer" and cat_score < MEDIUM_THRESHOLD:
        review_reasons.append("unclassified_category")

    scores = {
        "date": round(date_score, 2),
        "amount": round(amount_score, 2),
        "description": round(desc_score, 2),
        "account": round(acct_score, 2),
        "nature": round(nat_score, 2),
        "category": round(cat_score, 2),
        "subcategory": round(sub_score, 2),
    }
    bands: dict[str, FieldBand] = {k: score_to_band(v) for k, v in scores.items()}

    hard_ok = len(hard_errors) == 0
    if not hard_ok:
        overall_score = 0.0
        overall_band: FieldBand = "LOW"
        review_reasons = [*hard_errors, *review_reasons]
    else:
        # Core classification fields determine overall transaction confidence;
        # an unmapped account is resolved separately in the Account step without penalizing nature/category.
        core_min = min(scores["date"], scores["amount"], scores["nature"], scores["category"])
        weighted_avg = (
            scores["date"] * 0.15
            + scores["amount"] * 0.15
            + scores["description"] * 0.10
            + scores["nature"] * 0.30
            + scores["category"] * 0.20
            + scores["subcategory"] * 0.10
        )
        overall_score = round(min(weighted_avg, core_min + 0.12), 2)
        if core_min < MEDIUM_THRESHOLD:
            overall_score = min(overall_score, 0.72)
        overall_band = score_to_band(overall_score)

    requires_review = (not hard_ok) or (overall_band == "LOW") or bool(review_reasons)

    return FieldConfidenceReport(
        scores=scores,
        bands=bands,
        overall_score=overall_score,
        overall_band=overall_band,
        hard_validation_passed=hard_ok,
        hard_validation_errors=hard_errors,
        requires_review=requires_review,
        review_reasons=list(dict.fromkeys(review_reasons)),
    )
