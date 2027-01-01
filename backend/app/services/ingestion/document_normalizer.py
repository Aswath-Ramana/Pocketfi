"""Universal financial document normalizer (Stage 4 canonical intermediate representation)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.services.ingestion.column_map import column_mapping_to_indices
from app.services.ingestion.column_semantics import ColumnMappingResult, ColumnSemantic

CanonicalDirection = Literal[
    "EXPENSE",
    "INCOME",
    "TRANSFER_IN",
    "TRANSFER_OUT",
    "TRANSFER",
    "UNKNOWN",
]
DirectionSource = Literal["explicit_column", "debit_credit_split", "signed_amount", "none"]

_ISO_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_INLINE_DR_CR_RE = re.compile(r"\b(cr|dr|credit|debit)\b\.?\s*$", re.I)
_SUMMARY_ROW_RE = re.compile(
    r"^\s*(total|grand total|sub\s*total|page\s+\d+|end of statement|statement summary)\b",
    re.I,
)


class SourceDocumentMeta(BaseModel):
    filename: str = "upload.csv"
    format: str = "csv"
    document_type: str = "financial_statement"
    extraction_method: str = "delimited_text"
    primary_sheet: str = "Sheet1"
    header_row_index: int = 0
    institution: str | None = None
    total_raw_rows: int = 0


class CanonicalTransactionRecord(BaseModel):
    row_number: int
    raw_date: str
    date: date
    description: str
    amount: Decimal
    debit_amount: Decimal = Decimal("0")
    credit_amount: Decimal = Decimal("0")
    currency: str = "INR"
    direction: CanonicalDirection = "UNKNOWN"
    direction_source: DirectionSource = "none"
    raw_direction: str = ""
    source_account: str | None = None
    source_category: str | None = None
    source_subcategory: str | None = None
    reference: str | None = None
    running_balance: Decimal | None = None
    confidence: float = 0.95
    raw_cells: dict[str, str] = Field(default_factory=dict)


class NormalizedDocument(BaseModel):
    source_document: SourceDocumentMeta
    transactions: list[CanonicalTransactionRecord] = Field(default_factory=list)
    skipped_rows: int = 0
    unparseable_rows: list[dict[str, Any]] = Field(default_factory=list)


def parse_canonical_date(date_str: str) -> date | None:
    """Parse common Indian & international financial statement date strings without fabricating today()."""
    if not date_str or not str(date_str).strip():
        return None
    clean = str(date_str).strip().lstrip("\ufeff")

    # Reject obvious non-dates before fallback parsers guess
    if not re.search(r"\d", clean):
        return None

    formats = (
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%Y/%m/%d",
        "%d/%m/%y",
        "%d-%m-%y",
        "%m/%d/%Y",
        "%m/%d/%y",
        "%d.%m.%Y",
        "%d.%m.%y",
        "%Y.%m.%d",
        "%d-%b-%Y",
        "%d-%b-%y",
        "%d %b %Y",
        "%d %b %y",
        "%d %B %Y",
        "%b %d, %Y",
        "%B %d, %Y",
        "%d-%B-%Y",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%d-%m-%Y %H:%M:%S",
        "%d-%m-%Y %H:%M",
    )

    for candidate in (clean, clean.split("T")[0].split()[0]):
        try:
            return date.fromisoformat(candidate)
        except ValueError:
            pass
        for fmt in formats:
            try:
                return datetime.strptime(candidate, fmt).date()
            except ValueError:
                continue

    try:
        from dateutil import parser as du_parser

        return du_parser.parse(clean, dayfirst=True).date()
    except Exception:
        return None


def clean_amount_decimal(raw_val: Any) -> tuple[Decimal | None, str]:
    """
    Parse monetary cell to exact Decimal plus any inline trailing Dr/Cr token.
    Returns (None, '') if cell has no numeric value.
    """
    if raw_val is None:
        return None, ""
    s = str(raw_val).strip()
    if not s or s in ("-", "--", "N/A", "nil", "NIL"):
        return None, ""

    inline_dir = ""
    m_dir = _INLINE_DR_CR_RE.search(s)
    if m_dir:
        inline_dir = m_dir.group(1)
        s = s[: m_dir.start()].strip()

    negative = False
    if s.startswith("(") and s.endswith(")"):
        negative = True
        s = s[1:-1].strip()

    s = s.replace(",", "")
    cleaned = re.sub(r"[^\d.+-]", "", s)
    if not cleaned or cleaned in ("+", "-", ".", "+.", "-."):
        return None, inline_dir

    try:
        dec = Decimal(cleaned)
    except InvalidOperation:
        return None, inline_dir

    if negative and dec > 0:
        dec = -dec
    return dec, inline_dir


def normalize_explicit_direction(raw_dir: str) -> CanonicalDirection:
    d = re.sub(r"\s+", " ", (raw_dir or "").strip().lower()).rstrip(".")
    if not d:
        return "UNKNOWN"
    if d in ("transfer-in", "transfer in", "xfer in", "trin"):
        return "TRANSFER_IN"
    if d in ("transfer-out", "transfer out", "xfer out", "trout"):
        return "TRANSFER_OUT"
    if d in ("transfer", "xfer", "internal transfer"):
        return "TRANSFER"
    if d in ("exp", "expense", "debit", "dr", "withdrawal", "outflow", "out", "paid", "expense balance"):
        return "EXPENSE"
    if d in ("inc", "income", "credit", "cr", "deposit", "inflow", "in", "received", "income balance"):
        return "INCOME"
    return "UNKNOWN"


def _is_repeated_header_row(row: list[str], raw_headers: list[str]) -> bool:
    non_empty = [str(c).strip().lower() for c in row if str(c).strip()]
    if len(non_empty) < 2:
        return False
    header_set = {h.strip().lower() for h in raw_headers if h.strip()}
    if not header_set:
        return False
    matches = sum(1 for cell in non_empty if cell in header_set)
    return matches >= max(2, int(len(non_empty) * 0.6))


def _infer_currency_from_mapping(mapping: ColumnMappingResult, row: list[str], currency_idx: int) -> str:
    if 0 <= currency_idx < len(row):
        val = str(row[currency_idx]).strip().upper()
        if _ISO_CURRENCY_RE.match(val):
            return val
    amt_idx = mapping.index_for(ColumnSemantic.AMOUNT)
    if 0 <= amt_idx < len(mapping.columns):
        hdr = mapping.columns[amt_idx].header.strip().upper()
        if _ISO_CURRENCY_RE.match(hdr):
            return hdr
        m = re.search(r"\b(INR|USD|EUR|GBP|AED|SGD|CAD|AUD|JPY)\b", hdr)
        if m:
            return m.group(1)
    return "INR"


def normalize_tabular_rows(
    *,
    headers: list[str],
    data_rows: list[list[str]],
    column_mapping: ColumnMappingResult,
    tabular_meta: dict[str, Any] | None = None,
    header_row_index: int = 0,
) -> NormalizedDocument:
    """Convert raw extracted rows + resolved column mapping into canonical transaction records."""
    meta = tabular_meta or {}
    indices = column_mapping_to_indices(column_mapping)
    date_idx = indices["date_idx"]
    source_idx = indices["source_idx"]
    cat_idx = indices["cat_idx"]
    subcat_idx = indices["subcat_idx"]
    note_idx = indices["note_idx"]
    debit_idx = indices["debit_idx"]
    credit_idx = indices["credit_idx"]
    amt_idx = indices["amt_idx"]
    dir_idx = indices["dir_idx"]
    currency_idx = indices.get("currency_idx", -1)
    balance_idx = indices.get("balance_idx", -1)
    ref_idx = indices.get("ref_idx", -1)

    # Secondary text columns in case primary note column is blank on specific rows (e.g. Note vs Description)
    fallback_text_indices = [
        idx
        for idx, h in enumerate(headers)
        if idx != note_idx
        and any(k in h.strip().lower() for k in ("description", "narration", "note", "particulars", "remarks", "merchant"))
    ]

    source_doc = SourceDocumentMeta(
        filename=str(meta.get("filename") or "upload.csv"),
        format=str(meta.get("format") or "csv"),
        document_type="holdings" if meta.get("sheet_kind") == "holdings" else "financial_statement",
        extraction_method=str(meta.get("extraction_method") or meta.get("converted_from") or "delimited_text"),
        primary_sheet=str(meta.get("primary_sheet") or "Sheet1"),
        header_row_index=header_row_index,
        institution=column_mapping.institution,
        total_raw_rows=len(data_rows) + 1,
    )

    transactions: list[CanonicalTransactionRecord] = []
    unparseable_rows: list[dict[str, Any]] = []
    skipped_rows = 0

    def _cell(row: list[str], idx: int) -> str:
        return str(row[idx]).strip() if 0 <= idx < len(row) and row[idx] is not None else ""

    for offset, row in enumerate(data_rows, start=header_row_index + 2):
        if not row or all(not str(c).strip() for c in row):
            skipped_rows += 1
            continue

        if _is_repeated_header_row(row, headers):
            skipped_rows += 1
            continue

        joined_preview = " ".join(str(c).strip() for c in row if str(c).strip())
        raw_date = _cell(row, date_idx)
        parsed_dt = parse_canonical_date(raw_date)

        if parsed_dt is None:
            if _SUMMARY_ROW_RE.match(joined_preview) or not raw_date:
                skipped_rows += 1
            else:
                unparseable_rows.append(
                    {"row_number": offset, "reason": "invalid_date", "raw_date": raw_date}
                )
            continue

        raw_source = _cell(row, source_idx) or None
        raw_cat = _cell(row, cat_idx) or None
        raw_subcat = _cell(row, subcat_idx) or None
        description = _cell(row, note_idx)
        if not description:
            for fb_idx in fallback_text_indices:
                fb_val = _cell(row, fb_idx)
                if fb_val:
                    description = fb_val
                    break

        reference = _cell(row, ref_idx) or None
        bal_dec, _ = clean_amount_decimal(_cell(row, balance_idx)) if balance_idx >= 0 else (None, "")
        currency = _infer_currency_from_mapping(column_mapping, row, currency_idx)

        debit_dec, _ = clean_amount_decimal(_cell(row, debit_idx)) if debit_idx >= 0 else (None, "")
        credit_dec, _ = clean_amount_decimal(_cell(row, credit_idx)) if credit_idx >= 0 else (None, "")
        debit_val = abs(debit_dec) if debit_dec is not None else Decimal("0")
        credit_val = abs(credit_dec) if credit_dec is not None else Decimal("0")

        explicit_dir_raw = _cell(row, dir_idx)
        direction: CanonicalDirection = "UNKNOWN"
        direction_source: DirectionSource = "none"
        raw_direction_out = ""
        amount_dec: Decimal | None = None

        if debit_idx >= 0 or credit_idx >= 0:
            if credit_val > 0 and debit_val == 0:
                amount_dec = credit_val
                direction = "INCOME"
                direction_source = "debit_credit_split"
            elif debit_val > 0 and credit_val == 0:
                amount_dec = debit_val
                direction = "EXPENSE"
                direction_source = "debit_credit_split"
            elif debit_val > 0 or credit_val > 0:
                amount_dec = debit_val if debit_val >= credit_val else credit_val
                direction = "EXPENSE" if debit_val >= credit_val else "INCOME"
                direction_source = "debit_credit_split"
            else:
                amount_dec = Decimal("0")
            if explicit_dir_raw:
                mapped_dir = normalize_explicit_direction(explicit_dir_raw)
                if mapped_dir != "UNKNOWN":
                    direction = mapped_dir
                    direction_source = "explicit_column"
                    raw_direction_out = explicit_dir_raw
        elif amt_idx >= 0:
            raw_amt_val, inline_dir = clean_amount_decimal(_cell(row, amt_idx))
            if raw_amt_val is None:
                unparseable_rows.append(
                    {"row_number": offset, "reason": "invalid_amount", "raw_amount": _cell(row, amt_idx)}
                )
                continue

            dir_token = explicit_dir_raw or inline_dir
            if dir_token:
                mapped_dir = normalize_explicit_direction(dir_token)
                raw_direction_out = dir_token
                if mapped_dir != "UNKNOWN":
                    direction = mapped_dir
                    direction_source = "explicit_column"

            if raw_amt_val < 0:
                amount_dec = abs(raw_amt_val)
                if direction == "UNKNOWN":
                    direction = "EXPENSE"
                    direction_source = "signed_amount"
            else:
                amount_dec = raw_amt_val
        else:
            unparseable_rows.append({"row_number": offset, "reason": "missing_amount_column"})
            continue

        if amount_dec is None:
            skipped_rows += 1
            continue

        raw_cells = {
            headers[c_i]: str(row[c_i]).strip()
            for c_i in range(min(len(headers), len(row)))
            if str(row[c_i]).strip()
        }

        conf = 0.98 if (direction != "UNKNOWN" and description) else (0.88 if description else 0.75)

        transactions.append(
            CanonicalTransactionRecord(
                row_number=offset,
                raw_date=raw_date,
                date=parsed_dt,
                description=description,
                amount=amount_dec,
                debit_amount=debit_val,
                credit_amount=credit_val,
                currency=currency,
                direction=direction,
                direction_source=direction_source,
                raw_direction=raw_direction_out,
                source_account=raw_source,
                source_category=raw_cat,
                source_subcategory=raw_subcat,
                reference=reference,
                running_balance=bal_dec,
                confidence=conf,
                raw_cells=raw_cells,
            )
        )

    return NormalizedDocument(
        source_document=source_doc,
        transactions=transactions,
        skipped_rows=skipped_rows,
        unparseable_rows=unparseable_rows,
    )
