"""Fixture-based tests for deterministic parsers, deduplication, and batch rollback."""

from __future__ import annotations

import io
import uuid
from datetime import date
from decimal import Decimal

import openpyxl
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.finance import Asset, Transaction
from app.models.import_batches import ImportBatch
from app.services.ingestion.deterministic_parsers import (
    DeterministicParseError,
    commit_deterministic_result,
    detect_parser,
    list_import_batches,
    rollback_import_batch,
    run_deterministic_pipeline,
)


def _make_minimal_pdf(text_lines: list[str]) -> bytes:
    """Build a valid single-page PDF containing readable text lines for pdfplumber."""

    def _esc(s: str) -> str:
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    content_parts = ["BT", "/F1 10 Tf", "40 760 Td", "14 TL"]
    for line in text_lines:
        content_parts.append(f"({_esc(line)}) Tj T*")
    content_parts.append("ET")
    stream = "\n".join(content_parts).encode("latin-1", errors="replace")

    objs: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objs) + 1}\n".encode("ascii"))
    buf.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.write(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return buf.getvalue()


def _make_xlsx(rows: list[list[object]]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


@pytest.fixture()
def db_session():
    engine = create_engine("sqlite:///:memory:", future=True)
    # Create only the tables needed for deterministic ingestion & rollback
    ImportBatch.__table__.create(bind=engine)
    Transaction.__table__.create(bind=engine)
    Asset.__table__.create(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_mfc_cas_pdf_parse_period_and_reimport_zero_duplicates(db_session):
    user_id = "user-mfc-1"
    pdf_bytes = _make_minimal_pdf(
        [
            "MFCentral Consolidated Account Statement",
            "Statement Period: 01-Apr-2025 to 31-Mar-2026",
            "Folio No: 12345678/90",
            "Parag Parikh Flexi Cap Fund Direct Growth INF879O01027 Units: 120.500 Cost: 65000.00 Value: 88450.25",
            "Folio No: 98765432/11",
            "HDFC Nifty 50 Index Fund Direct Growth INF179KC1981 Units: 250.250 Cost: 40000.00 Value: 46120.50",
        ]
    )
    assert detect_parser("cas_2026.pdf", pdf_bytes) == "mfc_cas_pdf"

    res1 = run_deterministic_pipeline(db_session, user_id, filename="cas_2026.pdf", content=pdf_bytes)
    assert res1 is not None
    assert res1.parser_name == "mfc_cas_pdf"
    assert res1.period_start == date(2025, 4, 1)
    assert res1.period_end == date(2026, 3, 31)
    assert len(res1.holdings) == 2
    assert res1.duplicate_count == 0
    assert isinstance(res1.holdings[0].units, Decimal)
    assert isinstance(res1.holdings[0].current_value, Decimal)
    assert res1.holdings[0].isin == "INF879O01027"
    assert res1.holdings[0].folio == "12345678/90"
    assert res1.holdings[0].invested_value == Decimal("65000.00")
    assert res1.holdings[0].current_value == Decimal("88450.25")
    assert res1.import_batch_id is not None

    commit1 = commit_deterministic_result(db_session, user_id, res1)
    assert commit1["inserted_holdings"] == 2
    assert commit1["skipped_duplicates"] == 0

    # Re-import exact same CAS PDF -> zero new inserts, all flagged as duplicates
    res2 = run_deterministic_pipeline(db_session, user_id, filename="cas_2026.pdf", content=pdf_bytes)
    assert res2 is not None
    assert res2.duplicate_count == 2
    commit2 = commit_deterministic_result(db_session, user_id, res2)
    assert commit2["inserted_holdings"] == 0
    assert commit2["skipped_duplicates"] == 2
    assert db_session.query(Asset).filter(Asset.user_id == user_id).count() == 2


def test_zerodha_holdings_csv_and_tradebook_xlsx(db_session):
    user_id = "user-zerodha-1"
    holdings_csv = (
        "Instrument,ISIN,Qty.,Avg. cost,LTP,Cur. val\n"
        "RELIANCE,INE002A01018,10,2500.50,2950.75,29507.50\n"
        "TCS,INE467B01029,5,3400.00,4100.00,20500.00\n"
    ).encode("utf-8")

    assert detect_parser("zerodha_holdings.csv", holdings_csv) == "zerodha"
    res = run_deterministic_pipeline(db_session, user_id, filename="zerodha_holdings.csv", content=holdings_csv)
    assert res is not None
    assert len(res.holdings) == 2
    assert res.holdings[0].symbol == "RELIANCE"
    assert res.holdings[0].units == Decimal("10.0000")
    assert res.holdings[0].invested_value == Decimal("25005.00")
    assert res.holdings[0].current_value == Decimal("29507.50")

    commit_deterministic_result(db_session, user_id, res)
    res_dup = run_deterministic_pipeline(db_session, user_id, filename="zerodha_holdings.csv", content=holdings_csv)
    assert res_dup is not None
    assert res_dup.duplicate_count == 2

    tradebook_xlsx = _make_xlsx(
        [
            ["Symbol", "ISIN", "Trade Date", "Trade Type", "Quantity", "Price", "Trade ID", "Order ID"],
            ["INFY", "INE009A01021", "2026-01-10", "buy", 15, 1600.25, "TRD1001", "ORD1001"],
            ["INFY", "INE009A01021", "2026-02-15", "sell", 5, 1750.00, "TRD1002", "ORD1002"],
        ]
    )
    assert detect_parser("tradebook.xlsx", tradebook_xlsx) == "zerodha"
    tb_res = run_deterministic_pipeline(db_session, user_id, filename="tradebook.xlsx", content=tradebook_xlsx)
    assert tb_res is not None
    assert tb_res.period_start == date(2026, 1, 10)
    assert tb_res.period_end == date(2026, 2, 15)
    assert len(tb_res.transactions) == 2
    assert tb_res.transactions[0].amount == Decimal("24003.75")
    assert tb_res.transactions[0].type == "buy"
    assert tb_res.transactions[1].type == "sell"

    commit_deterministic_result(db_session, user_id, tb_res)
    tb_dup = run_deterministic_pipeline(db_session, user_id, filename="tradebook.xlsx", content=tradebook_xlsx)
    assert tb_dup is not None
    assert tb_dup.duplicate_count == 2


def test_groww_holdings_xlsx_and_statement_csv(db_session):
    user_id = "user-groww-1"
    groww_xlsx = _make_xlsx(
        [
            ["Groww Mutual Fund Holdings"],
            ["Statement Period: 01-01-2026 to 31-03-2026"],
            ["Scheme Name", "ISIN", "Folio", "Units", "Invested Value", "Current Value", "Current NAV"],
            ["Quant Small Cap Fund Direct Growth", "INF966L01689", "51029384", 80.5, 18000.0, 21450.75, 266.47],
        ]
    )
    assert detect_parser("groww_mf_holdings.xlsx", groww_xlsx) == "groww"
    res = run_deterministic_pipeline(db_session, user_id, filename="groww_mf_holdings.xlsx", content=groww_xlsx)
    assert res is not None
    assert res.parser_name == "groww"
    assert res.period_start == date(2026, 1, 1)
    assert res.period_end == date(2026, 3, 31)
    assert len(res.holdings) == 1
    assert res.holdings[0].asset_class == "Mutual Fund"
    assert res.holdings[0].units == Decimal("80.5000")
    assert res.holdings[0].current_value == Decimal("21450.75")

    commit_deterministic_result(db_session, user_id, res)
    res_dup = run_deterministic_pipeline(db_session, user_id, filename="groww_mf_holdings.xlsx", content=groww_xlsx)
    assert res_dup is not None
    assert res_dup.duplicate_count == 1

    groww_stmt = (
        "Scheme Name,Execution Date,Transaction Type,Amount,Units,NAV\n"
        "UTI Nifty 50 Index Fund,2026-03-05,SIP Purchase,5000.00,32.1234,155.65\n"
    ).encode("utf-8")
    assert detect_parser("groww_orders.csv", groww_stmt) == "groww"
    stmt_res = run_deterministic_pipeline(db_session, user_id, filename="groww_orders.csv", content=groww_stmt)
    assert stmt_res is not None
    assert len(stmt_res.transactions) == 1
    assert stmt_res.transactions[0].amount == Decimal("5000.00")
    assert stmt_res.transactions[0].units == Decimal("32.1234")


def test_finboom_csv_migration_and_rollback(db_session):
    user_id = "user-finboom-1"
    other_user = "user-other"
    finboom_csv = (
        "Date,Account Name,Transaction Type,Category,Subcategory,Merchant,Amount,Notes,Reference\n"
        "2026-01-05,HDFC Savings,Income,Salary,Monthly Salary,Acme Corp,125000.50,Jan Salary,FB-1\n"
        "2026-01-08,HDFC Savings,Expense,Food,Dining,Swiggy,842.25,Dinner order,FB-2\n"
    ).encode("utf-8")

    assert detect_parser("finboom_export.csv", finboom_csv) == "finboom_csv"
    res1 = run_deterministic_pipeline(db_session, user_id, filename="finboom_export.csv", content=finboom_csv)
    assert res1 is not None
    assert res1.parser_name == "finboom_csv"
    assert res1.period_start == date(2026, 1, 5)
    assert res1.period_end == date(2026, 1, 8)
    assert len(res1.transactions) == 2
    assert res1.transactions[0].amount == Decimal("125000.50")
    assert res1.transactions[0].type == "income"
    assert res1.transactions[1].amount == Decimal("842.25")
    assert res1.transactions[1].type == "expense"

    commit1 = commit_deterministic_result(db_session, user_id, res1)
    batch_id = commit1["import_batch_id"]
    assert commit1["inserted_transactions"] == 2
    assert db_session.query(Transaction).filter(Transaction.user_id == user_id).count() == 2

    # Re-import -> zero duplicates inserted
    res2 = run_deterministic_pipeline(db_session, user_id, filename="finboom_export.csv", content=finboom_csv)
    assert res2 is not None
    assert res2.duplicate_count == 2
    commit2 = commit_deterministic_result(db_session, user_id, res2)
    assert commit2["inserted_transactions"] == 0
    assert commit2["skipped_duplicates"] == 2

    # Confirm history list returns batches
    batches = list_import_batches(db_session, user_id)
    assert len(batches) == 2

    # Cross-tenant rollback must fail
    with pytest.raises(DeterministicParseError) as exc_info:
        rollback_import_batch(db_session, other_user, batch_id)
    assert exc_info.value.code == "not_found"

    # Owner rollback deletes linked transactions and marks batch rolled_back
    rb = rollback_import_batch(db_session, user_id, batch_id)
    assert rb["status"] == "rolled_back"
    assert rb["deleted_transactions"] == 2
    assert db_session.query(Transaction).filter(Transaction.user_id == user_id).count() == 0
    batch_row = db_session.query(ImportBatch).filter(ImportBatch.id == uuid.UUID(batch_id)).first()
    assert batch_row is not None
    assert batch_row.status == "rolled_back"
    assert batch_row.rolled_back_at is not None


def test_unsupported_format_returns_none_for_jev_fallback(db_session):
    generic_csv = b"col_a,col_b,col_c\nfoo,bar,baz\n"
    assert detect_parser("random.csv", generic_csv) is None
    assert run_deterministic_pipeline(db_session, "u1", filename="random.csv", content=generic_csv) is None
