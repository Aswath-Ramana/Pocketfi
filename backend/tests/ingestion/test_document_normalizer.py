"""Phase 2 — universal document extraction, data-profiled column mapping, and canonical normalizer tests."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.services.ingestion.column_map import column_mapping_to_indices, resolve_column_mapping
from app.services.ingestion.column_semantics import ColumnSemantic
from app.services.ingestion.document_normalizer import normalize_tabular_rows
from app.services.ingestion.tabular_extract import (
    TabularExtractError,
    _parse_pdf_statement_text_lines,
    extract_tabular_document,
    select_primary_sheet,
)


def test_data_profiled_column_mapping_disambiguates_duplicate_accounts_amount_and_empty_description():
    headers = [
        "Period",
        "Accounts",
        "Category",
        "Subcategory",
        "Note",
        "INR",
        "Income/Expense",
        "Tag",
        "Description",
        "Amount",
        "Currency",
        "Accounts",
    ]
    sample_rows = [
        ["11/12/2026", "ICICI", "🧘🏼 Health", "Hospital", "Appa medicine", "2500", "Exp.", "", "", "2500", "INR", "2500"],
        ["11/12/2026", "Chit", "Appa Outstanding", "", "Gopal chit", "10000", "Transfer-In", "", "", "10000", "INR", "10000"],
        ["10/12/2026", "Rupay", "🍜 Food", "Dinner", "Chapathi", "93", "Exp.", "", "", "93", "INR", "93"],
    ]

    mapping = resolve_column_mapping(headers=headers, sample_rows=sample_rows)
    assert mapping.requires_manual_mapping is False
    assert mapping.index_for(ColumnSemantic.DATE) == 0
    assert mapping.index_for(ColumnSemantic.ACCOUNT) == 1
    assert mapping.index_for(ColumnSemantic.CATEGORY) == 2
    assert mapping.index_for(ColumnSemantic.SUBCATEGORY) == 3
    assert mapping.index_for(ColumnSemantic.DESCRIPTION) == 4
    assert mapping.index_for(ColumnSemantic.DIRECTION) == 6
    assert mapping.index_for(ColumnSemantic.AMOUNT) == 9
    assert mapping.index_for(ColumnSemantic.CURRENCY) == 10
    # Numeric trailing Accounts column and empty Description column must be ignored
    assert mapping.columns[11].semantic == ColumnSemantic.IGNORE
    assert mapping.columns[8].semantic == ColumnSemantic.IGNORE
    assert mapping.columns[5].semantic == ColumnSemantic.IGNORE


def test_missing_direction_column_is_not_fabricated_from_last_column():
    headers = ["Date", "Narration", "Amount", "Balance"]
    sample_rows = [["2026-12-01", "UPI-SWIGGY", "250.00", "14500.00"]]
    mapping = resolve_column_mapping(headers=headers, sample_rows=sample_rows)
    indices = column_mapping_to_indices(mapping)
    assert indices["dir_idx"] == -1
    assert indices["balance_idx"] == 3


def test_xls_html_table_adapter():
    html_xls = b"""<html><body>
    <table>
      <tr><th>Date</th><th>Particulars</th><th>Debit</th><th>Credit</th><th>Balance</th></tr>
      <tr><td>01/12/2026</td><td>UPI-ZOMATO</td><td>486.00</td><td></td><td>12000.00</td></tr>
      <tr><td>02/12/2026</td><td>SALARY</td><td></td><td>200000.00</td><td>212000.00</td></tr>
    </table>
    </body></html>"""
    doc = extract_tabular_document(filename="sbi_statement.xls", content=html_xls)
    sheet = select_primary_sheet(doc)
    assert doc.format == "xls"
    assert doc.metadata["extraction_method"] == "xls_html_table"
    assert sheet.sheet_kind == "transactions"
    assert len(sheet.rows) == 3


def test_xls_xml_spreadsheetml_adapter():
    xml_xls = b"""<?xml version="1.0"?>
    <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
              xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
      <Worksheet ss:Name="Statement">
        <Table>
          <Row><Cell><Data>Date</Data></Cell><Cell><Data>Description</Data></Cell><Cell><Data>Amount</Data></Cell></Row>
          <Row><Cell><Data>2026-12-10</Data></Cell><Cell><Data>Chapathi</Data></Cell><Cell><Data>93.00</Data></Cell></Row>
        </Table>
      </Worksheet>
    </Workbook>"""
    doc = extract_tabular_document(filename="export.xls", content=xml_xls)
    sheet = select_primary_sheet(doc)
    assert doc.format == "xls"
    assert doc.metadata["extraction_method"] == "xls_xml"
    assert sheet.name == "Statement"
    assert len(sheet.rows) == 2


def test_encrypted_office_workbook_raises_password_protected():
    encrypted_ole2 = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64 + b"EncryptedPackage" + b"\x00" * 64
    for fname in ("locked.xlsx", "locked.xls"):
        with pytest.raises(TabularExtractError) as exc:
            extract_tabular_document(filename=fname, content=encrypted_ole2)
        assert exc.value.code == "password_protected"


def test_pdf_borderless_statement_text_line_parser():
    pages = [
        """HDFC BANK STATEMENT
        Page 1 of 1
        11/12/2026  UPI-APPA MEDICINE-9921    2,500.00 Dr   45,200.00
                    PHARMACY CHENNAI
        01/12/2026  NEFT SALARY CREDIT        2,00,000.00 Cr  2,45,200.00
        Closing Balance 2,45,200.00
        """
    ]
    rows = _parse_pdf_statement_text_lines(pages)
    assert rows[0] == ["Date", "Description", "Amount", "Direction", "Balance"]
    assert len(rows) == 3
    assert "PHARMACY CHENNAI" in rows[1][1]
    assert rows[1][2] == "2,500.00"
    assert rows[1][3].lower() == "dr"
    assert rows[2][3].lower() == "cr"


def test_canonical_normalizer_preserves_decimal_direction_and_skips_footers():
    headers = ["Period", "Accounts", "Category", "Subcategory", "Note", "INR", "Income/Expense", "Amount", "Currency", "Accounts"]
    data_rows = [
        ["11/12/2026", "ICICI", "🧘🏼 Health", "Hospital", "Appa medicine", "2500", "Exp.", "2500.50", "INR", "2500.50"],
        ["Period", "Accounts", "Category", "Subcategory", "Note", "INR", "Income/Expense", "Amount", "Currency", "Accounts"],
        ["01/12/2026", "ICICI", "💰 Salary", "", "Salary", "200000", "Income", "200000", "INR", "200000"],
        ["Total", "", "", "", "", "", "", "202500.50", "INR", ""],
        ["not-a-date", "ICICI", "Food", "", "Bad date row", "50", "Exp.", "50", "INR", "50"],
    ]
    mapping = resolve_column_mapping(headers=headers, sample_rows=data_rows[:3])
    norm = normalize_tabular_rows(headers=headers, data_rows=data_rows, column_mapping=mapping)

    assert len(norm.transactions) == 2
    assert norm.skipped_rows == 2  # repeated header + Total summary row
    assert len(norm.unparseable_rows) == 1
    assert norm.unparseable_rows[0]["reason"] == "invalid_date"

    t0 = norm.transactions[0]
    assert t0.date == date(2026, 12, 11)
    assert t0.amount == Decimal("2500.50")
    assert t0.direction == "EXPENSE"
    assert t0.direction_source == "explicit_column"
    assert t0.source_account == "ICICI"
    assert t0.currency == "INR"

    t1 = norm.transactions[1]
    assert t1.date == date(2026, 12, 1)
    assert t1.amount == Decimal("200000")
    assert t1.direction == "INCOME"
