"""Phase 3 — intelligent classification, source taxonomy mapping, merchant word-boundaries, and per-field confidence tests."""

from __future__ import annotations

from datetime import date

from app.services.ingestion.confidence_scoring import compute_row_field_confidence
from app.services.ingestion.merchant_normalize import normalize_import_merchant
from app.services.ingestion.pocketfi_taxonomy import map_external_source_taxonomy
from app.services.ingestion.transaction_nature import (
    TransactionNature,
    classify_transaction_nature_deterministic,
)
from app.services.ingestion.trusted_merchant_mappings import trusted_merchant_pair


def test_emi_substring_does_not_misfire_on_rosemilk_gemini_or_semiya():
    for note in ("Rosemilk", "Gemini", "Semiya", "Anil semiya"):
        res = classify_transaction_nature_deterministic(
            narration=note,
            raw_direction="Exp.",
            debit_val=60.0,
        )
        assert res.nature == TransactionNature.EXPENSE, f"{note} wrongly classified as {res.nature}"
        assert res.confidence == "HIGH"


def test_retail_easy_buy_is_expense_not_investment_transaction():
    res = classify_transaction_nature_deterministic(
        narration="Easy buy",
        raw_category="Apparel",
        raw_subcategory="Clothing",
        raw_direction="Exp.",
        debit_val=2662.0,
    )
    assert res.nature == TransactionNature.EXPENSE
    assert res.confidence == "HIGH"


def test_explicit_transfer_direction_checks_counterparty_ownership():
    # Owned counterparty -> HIGH confidence, no review needed
    owned = classify_transaction_nature_deterministic(
        narration="Cash withdrawal",
        raw_direction="Transfer-In",
        source_account_name="Cash",
        raw_category="ICICI",
        known_account_names={"Cash", "ICICI"},
    )
    assert owned.nature == TransactionNature.INTERNAL_TRANSFER
    assert owned.confidence == "HIGH"
    assert owned.requires_review is False

    # Unverified counterparty -> retains INTERNAL_TRANSFER but flags review
    unverified = classify_transaction_nature_deterministic(
        narration="Gopal chit",
        raw_direction="Transfer-In",
        source_account_name="Chit",
        raw_category="Appa Outstanding",
        known_account_names=set(),
    )
    assert unverified.nature == TransactionNature.INTERNAL_TRANSFER
    assert unverified.requires_review is True


def test_external_source_taxonomy_maps_real_tracker_categories():
    cases = [
        ("Health", "Hospital", "expense", ("Health", "Medical")),
        ("Health", "Shreya", "expense", ("Health", "Medical")),
        ("Food", "Dinner", "expense", ("Food", "Dining")),
        ("Food", "Snacks", "expense", ("Food", "Dining")),
        ("Household", "Vegetables", "expense", ("Food", "Groceries")),
        ("Household", "Subscription", "expense", ("Social", "Subscriptions")),
        ("Household", "Rent", "expense", ("Housing", "Rent")),
        ("Household", "Recharge", "expense", ("Housing", "Utilities")),
        ("Transport", "Car", "expense", ("Travel", "Commute")),
        ("Transport", "Tickets", "expense", ("Travel", "Travel")),
        ("Apparel", "Clothing", "expense", ("Shopping", "Clothes")),
        ("Social Life", "Vacation", "expense", ("Travel", "Travel")),
        ("Social Life", "Others", "expense", ("Social", "Outings")),
        ("Standard", "EMI", "expense", ("Misc", "Fees")),
        ("Salary", "", "income", ("Earned", "Salary")),
        ("Bonus", "", "income", ("Earned", "Bonus & Incentives")),
        ("Allowance", "", "income", ("Other", "Gifts & Allowances")),
    ]
    for cat, sub, ctype, expected in cases:
        mapped = map_external_source_taxonomy(raw_category=cat, raw_subcategory=sub, category_type=ctype)
        assert mapped is not None, f"Failed to map ({cat}, {sub})"
        assert (mapped[0], mapped[1]) == expected, f"({cat}, {sub}) mapped to {mapped}, expected {expected}"


def test_merchant_word_boundaries_prevent_false_brand_hits():
    assert trusted_merchant_pair(merchant="Chocolate Cake", narration="Chocolate", category_type="expense") is None
    assert trusted_merchant_pair(merchant="Motorola Charger", narration="Motorola", category_type="expense") is None
    assert normalize_import_merchant("Chocolate Shake").merchant != "Ola"

    assert trusted_merchant_pair(merchant="Swiggy Instamart", narration="", category_type="expense") == ("Food", "Groceries")
    assert trusted_merchant_pair(merchant="Easy Buy", narration="", category_type="expense") == ("Shopping", "Clothes")
    assert trusted_merchant_pair(merchant="Cursor AI", narration="", category_type="expense") == ("Social", "Subscriptions")
    assert trusted_merchant_pair(merchant="Aravind hospital", narration="", category_type="expense") == ("Health", "Medical")


def test_per_field_confidence_independent_account_and_hard_validation_guard():
    # Unmapped account ("ICICI") does NOT corrupt high-confidence nature/category
    report = compute_row_field_confidence(
        parsed_date=date(2026, 12, 11),
        raw_date="11/12/2026",
        amount=2500.0,
        description="Appa medicine",
        merchant_norm_blob={"confidence": "MEDIUM"},
        source_account="ICICI",
        matched_existing_account=False,
        tx_type="expense",
        nature_blob={"nature": "EXPENSE", "confidence": "HIGH", "requires_review": False, "evidence": ["explicit_raw_direction"]},
        taxonomy_blob={"classification_source": "statement_column", "confidence": "HIGH", "requires_review": False},
        category="Health",
        subcategory="Medical",
    )
    assert report.hard_validation_passed is True
    assert report.bands["nature"] == "HIGH"
    assert report.bands["category"] == "HIGH"
    assert report.bands["account"] == "MEDIUM"
    assert report.overall_band == "HIGH"
    assert report.requires_review is False

    # Hard validation failure (missing date or zero amount) overrides AI high confidence
    bad_report = compute_row_field_confidence(
        parsed_date=None,
        raw_date="",
        amount=0.0,
        description="Swiggy",
        merchant_norm_blob={"confidence": "HIGH"},
        source_account="ICICI",
        matched_existing_account=True,
        tx_type="expense",
        nature_blob={"nature": "EXPENSE", "confidence": "HIGH", "requires_review": False},
        taxonomy_blob={"classification_source": "jev", "confidence": "HIGH", "requires_review": False},
        category="Food",
        subcategory="Dining",
    )
    assert bad_report.hard_validation_passed is False
    assert bad_report.overall_band == "LOW"
    assert bad_report.requires_review is True
