"""Category + subcategory engine with PocketFi taxonomy validation."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.services.ingestion import jev_category_classify as jev_category_module
from app.services.ingestion.jev_batch_analyzer import batch_analyzer_enabled
from app.services.ingestion.categorization_rule_service import find_categorization_rule, list_categorization_rules
from app.services.ingestion.deterministic_taxonomy import deterministic_taxonomy_pair
from app.services.ingestion.local_decision_model import UserDecisionModelSuite, build_user_decision_models
from app.services.ingestion.merchant_rule_service import find_matching_merchant_rule, list_enabled_merchant_rules
from app.services.ingestion.pocketfi_taxonomy import (
    expense_category_label,
    income_category_label,
    map_external_source_taxonomy,
    resolve_expense_category_key,
    resolve_income_main_key,
    subcategory_slug,
)
from app.services.ingestion.taxonomy_user_context import (
    UserTaxonomyContext,
    build_user_taxonomy_context,
    fallback_pair,
    finalize_taxonomy_pair,
    validate_taxonomy_pair,
)
from app.services.ingestion.trusted_merchant_mappings import trusted_merchant_pair
from app.services.ingestion.taxonomy_types import TaxonomyClassification
from app.services.ingestion.transaction_nature import TransactionNature, ledger_type_from_nature, should_apply_expense_income_category


def _pair_from_statement_column(
    ctx: UserTaxonomyContext,
    *,
    raw_category: str | None,
    raw_subcategory: str | None,
) -> tuple[TaxonomyClassification | None, bool]:
    if (not raw_category or not str(raw_category).strip()) and (not raw_subcategory or not str(raw_subcategory).strip()):
        return None, False

    raw_cat_s = (raw_category or "").strip()
    raw_sub_s = (raw_subcategory or "").strip() or None

    # 1. Exact match against user's custom or standard taxonomy context
    for key, meta in ctx.categories.items():
        if raw_cat_s and (key.lower() == raw_cat_s.lower() or meta["label"].lower() == raw_cat_s.lower()):
            if raw_sub_s:
                matched_sub = next((s for s in meta["subcategories"] if s.lower() == raw_sub_s.lower()), None)
                if matched_sub:
                    return (
                        finalize_taxonomy_pair(
                            ctx,
                            category_key=key,
                            subcategory=matched_sub,
                            classification_source="statement_column",
                            confidence="HIGH",
                            evidence=["csv_category_exact"],
                        ),
                        True,
                    )

    # 2. External app / bank statement taxonomy mapping
    mapped = map_external_source_taxonomy(
        raw_category=raw_cat_s,
        raw_subcategory=raw_sub_s,
        category_type=ctx.category_type,
    )
    if mapped:
        m_key, m_sub, is_specific = mapped
        if m_key in ctx.categories:
            ok, _ = validate_taxonomy_pair(ctx, category_key=m_key, subcategory=m_sub)
            target_sub = m_sub if ok else None
            return (
                finalize_taxonomy_pair(
                    ctx,
                    category_key=m_key,
                    subcategory=target_sub,
                    classification_source="statement_column",
                    confidence="HIGH" if is_specific else "MEDIUM",
                    evidence=["csv_category_mapped"],
                ),
                is_specific,
            )

    return None, False


def _statement_is_generic(statement: TaxonomyClassification) -> bool:
    """A blank or miscellaneous statement column should not block the note."""
    sub = (statement.subcategory or "").strip()
    if statement.category_id == "Misc" and sub in ("", "Other"):
        return True
    if statement.category_id == "Other" and sub in ("", "Other Income"):
        return True
    return False


def classify_import_taxonomy(
    db: Session,
    *,
    user_id: str,
    nature: TransactionNature,
    merchant: str,
    narration: str,
    raw_category: str | None = None,
    raw_subcategory: str | None = None,
    amount: float | None = None,
    allow_row_jev: bool | None = None,
    preloaded_ctx: UserTaxonomyContext | None = None,
    preloaded_cat_rules: list | None = None,
    preloaded_merchant_rules: list | None = None,
    preloaded_decision_models: UserDecisionModelSuite | None = None,
) -> TaxonomyClassification | None:
    if not should_apply_expense_income_category(nature):
        return None

    tx_type = ledger_type_from_nature(nature)
    category_type = "income" if tx_type == "income" else "expense"
    ctx = preloaded_ctx or build_user_taxonomy_context(db, user_id, category_type=category_type)
    text = f"{merchant} {narration}".strip()

    cat_rules = preloaded_cat_rules if preloaded_cat_rules is not None else list_categorization_rules(db, user_id)
    cat_rule = find_categorization_rule(
        cat_rules,
        merchant=merchant,
        narration=narration,
        transaction_nature=nature.value,
    )
    if cat_rule and cat_rule.category_type == category_type:
        return finalize_taxonomy_pair(
            ctx,
            category_key=cat_rule.category_key,
            subcategory=cat_rule.subcategory,
            classification_source="user_categorization_rule",
            confidence="HIGH",
            evidence=[f"import_categorization_rule:{cat_rule.id}"],
        )

    merchant_rules = (
        preloaded_merchant_rules if preloaded_merchant_rules is not None else list_enabled_merchant_rules(db, user_id)
    )
    merchant_rule = find_matching_merchant_rule(merchant_rules, merchant=merchant, narration=narration)
    if merchant_rule and should_apply_expense_income_category(nature):
        if category_type == "expense":
            key = resolve_expense_category_key(merchant_rule.category)
            sub = merchant_rule.subcategory
        else:
            key = resolve_income_main_key(category=merchant_rule.category, subcategory=merchant_rule.subcategory)
            sub = merchant_rule.subcategory or merchant_rule.category
        return finalize_taxonomy_pair(
            ctx,
            category_key=key,
            subcategory=sub,
            classification_source="user_merchant_rule",
            confidence="HIGH",
            evidence=[f"import_merchant_rule:{merchant_rule.id}"],
        )

    trusted = trusted_merchant_pair(merchant=merchant, narration=narration, category_type=category_type)
    if trusted:
        cat_key, sub = trusted
        return finalize_taxonomy_pair(
            ctx,
            category_key=cat_key,
            subcategory=sub,
            classification_source="trusted_merchant_mapping",
            confidence="HIGH",
            evidence=["pocketfi_merchant_map"],
        )

    statement, statement_is_specific = _pair_from_statement_column(
        ctx, raw_category=raw_category, raw_subcategory=raw_subcategory
    )
    if statement and statement_is_specific and not _statement_is_generic(statement):
        ok, _ = validate_taxonomy_pair(ctx, category_key=statement.category_id, subcategory=statement.subcategory)
        if ok:
            return statement

    det = deterministic_taxonomy_pair(text=text, category_type=category_type)
    if det:
        cat_key, sub = det
        return finalize_taxonomy_pair(
            ctx,
            category_key=cat_key,
            subcategory=sub,
            classification_source="deterministic_narration",
            confidence="MEDIUM",
            evidence=["keyword_lexicon"],
        )

    if statement and not _statement_is_generic(statement):
        ok, _ = validate_taxonomy_pair(ctx, category_key=statement.category_id, subcategory=statement.subcategory)
        if ok:
            return statement

    # Local TF-IDF + Multinomial Naive Bayes + User History k-NN decision model
    models = preloaded_decision_models or build_user_decision_models(db, user_id)
    allowed_pairs = {
        (k, sub)
        for k, meta in ctx.categories.items()
        for sub in (meta.get("subcategories") or [])
    }
    decision_pred = models.for_category_type(category_type).predict(
        merchant=merchant,
        narration=narration,
        amount=amount,
        allowed_classes=allowed_pairs or None,
    )
    if decision_pred and not decision_pred.requires_review:
        return finalize_taxonomy_pair(
            ctx,
            category_key=decision_pred.category_key,
            subcategory=decision_pred.subcategory,
            classification_source="local_decision_model",
            confidence=decision_pred.confidence_band,
            evidence=decision_pred.evidence,
            requires_review=False,
        )

    use_row_jev = allow_row_jev if allow_row_jev is not None else not batch_analyzer_enabled()
    if use_row_jev:
        jev = jev_category_module.classify_taxonomy_with_jev(
            db=db,
            user_id=user_id,
            merchant=text or merchant or narration,
            category_type=category_type,
        )
        if jev:
            return jev

    if batch_analyzer_enabled():
        fb_key, fb_label, fb_sub = fallback_pair(ctx)
        if decision_pred:
            ok, _ = validate_taxonomy_pair(
                ctx,
                category_key=decision_pred.category_key,
                subcategory=decision_pred.subcategory,
            )
            if ok:
                fb_key = decision_pred.category_key
                fb_label = ctx.categories[fb_key]["label"]
                fb_sub = decision_pred.subcategory
        return TaxonomyClassification(
            category_id=fb_key,
            category=fb_label,
            subcategory_id=subcategory_slug(fb_sub),
            subcategory=fb_sub or None,
            classification_source="pending_batch",
            confidence="REVIEW_REQUIRED",
            requires_review=True,
            evidence=["awaiting_jev_batch", *(decision_pred.evidence if decision_pred else [])],
        )

    fb_key, fb_label, fb_sub = fallback_pair(ctx)
    if decision_pred:
        ok, _ = validate_taxonomy_pair(
            ctx,
            category_key=decision_pred.category_key,
            subcategory=decision_pred.subcategory,
        )
        if ok:
            fb_key = decision_pred.category_key
            fb_label = ctx.categories[fb_key]["label"]
            fb_sub = decision_pred.subcategory
    return TaxonomyClassification(
        category_id=fb_key,
        category=fb_label,
        subcategory_id=subcategory_slug(fb_sub),
        subcategory=fb_sub or None,
        classification_source="fallback",
        confidence="REVIEW_REQUIRED",
        requires_review=True,
        evidence=["no_rule_match", *(decision_pred.evidence if decision_pred else [])],
    )
