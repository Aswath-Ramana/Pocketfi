"""Unified user learning service for import classification, merchant rules, and account aliases (Phase 3)."""

from __future__ import annotations

from dataclasses import dataclass, field
from sqlalchemy.orm import Session

from app.models.import_intelligence import ImportCategorizationRule, ImportMerchantRule
from app.services.ingestion.categorization_rule_service import list_categorization_rules
from app.services.ingestion.learn_from_correction import (
    merchant_pattern_from_text,
    remember_category_for_merchant,
    taxonomy_from_commit_row,
)
from app.services.ingestion.merchant_rule_service import list_enabled_merchant_rules, upsert_merchant_rule
from app.services.ingestion.local_decision_model import UserDecisionModelSuite, build_user_decision_models
from app.services.ingestion.pocketfi_taxonomy import expense_category_label, income_category_label
from app.services.ingestion.taxonomy_user_context import UserTaxonomyContext, build_user_taxonomy_context

# Canonical classification rule precedence (highest to lowest)
RULE_PRECEDENCE: tuple[str, ...] = (
    "user_override",
    "verified_source_direction",
    "user_categorization_rule",
    "user_merchant_rule",
    "trusted_merchant_mapping",
    "statement_column",
    "deterministic_narration",
    "local_decision_model",
    "ai_classification",
    "manual_review",
)


@dataclass
class PreloadedUserLearningBundle:
    expense_ctx: UserTaxonomyContext
    income_ctx: UserTaxonomyContext
    categorization_rules: list[ImportCategorizationRule] = field(default_factory=list)
    merchant_rules: list[ImportMerchantRule] = field(default_factory=list)
    account_aliases: dict[str, str] = field(default_factory=dict)
    decision_models: UserDecisionModelSuite | None = None

    def context_for_nature(self, ledger_tx_type: str) -> UserTaxonomyContext:
        return self.income_ctx if ledger_tx_type == "income" else self.expense_ctx


def preload_user_learning_bundle(
    db: Session,
    user_id: str,
    *,
    existing_account_names: set[str] | None = None,
) -> PreloadedUserLearningBundle:
    """Load user taxonomy overrides, custom categories, merchant/category rules, and account aliases once per preview."""
    expense_ctx = build_user_taxonomy_context(db, user_id, category_type="expense")
    income_ctx = build_user_taxonomy_context(db, user_id, category_type="income")
    cat_rules = list_categorization_rules(db, user_id)
    all_m_rules = list_enabled_merchant_rules(db, user_id)

    owned_by_lower = {name.lower(): name for name in (existing_account_names or set())}
    merchant_rules: list[ImportMerchantRule] = []
    account_aliases: dict[str, str] = {}

    for rule in all_m_rules:
        if rule.match_field == "account_alias":
            alias_key = (rule.pattern or "").strip().lower()
            target_label = (rule.merchant_label or "").strip()
            if alias_key and target_label:
                canonical = owned_by_lower.get(target_label.lower())
                if canonical:
                    account_aliases.setdefault(alias_key, canonical)
        else:
            merchant_rules.append(rule)

    return PreloadedUserLearningBundle(
        expense_ctx=expense_ctx,
        income_ctx=income_ctx,
        categorization_rules=cat_rules,
        merchant_rules=merchant_rules,
        account_aliases=account_aliases,
        decision_models=build_user_decision_models(db, user_id),
    )


def remember_account_alias(
    db: Session,
    *,
    user_id: str,
    source_alias: str,
    target_account_name: str,
) -> ImportMerchantRule | None:
    """Persist a user-confirmed statement account alias -> owned account mapping."""
    alias_clean = (source_alias or "").strip()
    target_clean = (target_account_name or "").strip()
    if not alias_clean or not target_clean:
        return None
    if alias_clean.lower() == target_clean.lower() or alias_clean.lower() == "cash account":
        return None

    return upsert_merchant_rule(
        db,
        user_id=user_id,
        pattern=alias_clean.lower(),
        category="account_alias",
        subcategory=None,
        merchant_label=target_clean,
        match_type="exact",
        match_field="account_alias",
        priority=100,
    )


def learn_from_committed_transaction(
    db: Session,
    *,
    user_id: str,
    tx_data: dict,
    tx_type: str,
    nature_value: str,
    commit_merchant: str,
) -> bool:
    """
    Persist user-approved category/merchant classification rules from an import commit row.
    Returns True when a categorization rule was recorded/updated.
    """
    triple = taxonomy_from_commit_row(tx_data=tx_data, tx_type=tx_type)
    if not triple:
        return False

    category_type, category_key, subcategory = triple
    narration = str(tx_data.get("note") or tx_data.get("merchant") or "")
    remembered = remember_category_for_merchant(
        db,
        user_id=user_id,
        merchant=commit_merchant,
        narration=narration,
        transaction_nature=nature_value,
        category_key=category_key,
        subcategory=subcategory,
        category_type=category_type,
    )
    if not remembered:
        return False

    # Also store clean merchant label + category in ImportMerchantRule for merchant normalization reuse
    pattern = merchant_pattern_from_text(commit_merchant, narration)
    if pattern and commit_merchant.strip():
        cat_label = (
            income_category_label(category_key)
            if category_type == "income"
            else expense_category_label(category_key)
        )
        upsert_merchant_rule(
            db,
            user_id=user_id,
            pattern=pattern,
            category=cat_label,
            subcategory=remembered.subcategory,
            merchant_label=commit_merchant.strip()[:80],
            match_type=remembered.match_type,
            match_field="merchant",
            priority=100,
        )
    return True
