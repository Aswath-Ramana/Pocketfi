"""Tests for the local TF-IDF + Multinomial Naive Bayes + User History k-NN decision model."""

from __future__ import annotations

import time
from datetime import date
from decimal import Decimal

from app.models.finance import Transaction
from app.services.ingestion.confidence_scoring import compute_row_field_confidence
from app.services.ingestion.local_decision_model import build_user_decision_models
from app.services.ingestion.taxonomy_classifier import classify_import_taxonomy
from app.services.ingestion.taxonomy_types import taxonomy_classification_public
from app.services.ingestion.transaction_nature import TransactionNature
from tests.conftest import create_test_profile


def test_seed_model_classifies_indian_colloquial_and_morphology_variants():
    """Subword n-grams + Indian UPI priors should classify unseen shop names without exact phrase hits."""
    suite = build_user_decision_models(None, None)
    exp = suite.expense_model

    # Unseen shop name with subword morphology ("medicos", "surgicals")
    med = exp.predict(merchant="SRI MURUGAN MEDICOS", narration="UPI/918273/srimuruganmedicos@okicici", amount=420.0)
    assert med is not None
    assert (med.category_key, med.subcategory) == ("Health", "Medical")
    assert not med.requires_review

    # Unseen provision / kirana store
    groc = exp.predict(merchant="LAKSHMI PROVISION STORES", narration="UPI-lakshmiprov@ybl", amount=680.0)
    assert groc is not None
    assert (groc.category_key, groc.subcategory) == ("Food", "Groceries")
    assert not groc.requires_review

    # Unseen fuel bunk
    fuel = exp.predict(merchant="SRI BALAJI PETROL BUNK", narration="POS 4412 FUEL", amount=1500.0)
    assert fuel is not None
    assert (fuel.category_key, fuel.subcategory) == ("Travel", "Commute")
    assert not fuel.requires_review

    # Unseen tailoring / silks shop
    clothes = exp.predict(merchant="KANCHI SILKS AND READYMADES", narration="UPI payment", amount=3400.0)
    assert clothes is not None
    assert (clothes.category_key, clothes.subcategory) == ("Shopping", "Clothes")
    assert not clothes.requires_review


def test_gibberish_note_does_not_hallucinate_confident_category():
    """Pure numeric/opaque reference codes with no signal must stay None (sent to review)."""
    suite = build_user_decision_models(None, None)
    pred = suite.expense_model.predict(merchant="TXN 9988112233", narration="UTR 445566778899", amount=500.0)
    assert pred is None


def test_benchmark_2500_rows_under_250ms():
    """Predicting 2,500 rows must stay fast (<250 ms) for responsive statement previews."""
    suite = build_user_decision_models(None, None)
    sample_notes = [
        ("SRI VINAYAGA MEDICALS", "UPI/med@ybl", 310.0),
        ("ANNAI PROVISION STORE", "UPI/prov@okaxis", 890.0),
        ("RAJA TEA STALL", "UPI/chai@paytm", 35.0),
        ("METRO PARKING LOT", "UPI/park@ibl", 40.0),
        ("GREEN SALOON HAIRCUT", "UPI/salon@ybl", 250.0),
    ] * 500  # 2,500 rows

    t0 = time.perf_counter()
    for m, n, a in sample_notes:
        suite.expense_model.predict(merchant=m, narration=n, amount=a)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 250.0, f"2,500 predictions took {elapsed_ms:.1f} ms"


def test_user_history_knn_learns_personal_vendor_and_clears_review_flag(db):
    """A personal merchant name in the user's ledger history must auto-categorize future uploads."""
    profile = create_test_profile(db)
    # Seed 2 historical transactions to an opaque personal vendor "Ramesh Anna" categorized as Home -> Utilities
    for idx in range(2):
        db.add(
            Transaction(
                user_id=profile.user_id,
                amount=Decimal("600.00"),
                type="expense",
                category="Home",
                subcategory="Utilities",
                merchant="Ramesh Anna",
                description="Ramesh Anna water can",
                transaction_date=date(2026, 11, 10 + idx),
            )
        )
    db.commit()

    suite = build_user_decision_models(db, profile.user_id)
    tax = classify_import_taxonomy(
        db,
        user_id=profile.user_id,
        nature=TransactionNature.EXPENSE,
        merchant="Ramesh Anna",
        narration="UPI/88271/Ramesh Anna",
        amount=600.0,
        allow_row_jev=False,
        preloaded_decision_models=suite,
    )
    assert tax is not None
    assert tax.classification_source == "local_decision_model"
    assert tax.category == "Home"
    assert tax.subcategory == "Utilities"
    assert not tax.requires_review

    # Verify confidence_scoring marks the row ready without review
    report = compute_row_field_confidence(
        parsed_date=date(2026, 12, 11),
        raw_date="2026-12-11",
        amount=600.0,
        description="Ramesh Anna",
        merchant_norm_blob={"confidence": "HIGH"},
        source_account="ICICI",
        matched_existing_account=True,
        tx_type="expense",
        nature_blob={"nature": "EXPENSE", "confidence": "HIGH", "requires_review": False},
        taxonomy_blob=taxonomy_classification_public(tax),
        category=tax.category,
        subcategory=tax.subcategory,
    )
    assert not report.requires_review
    assert report.scores["category"] >= 0.82
