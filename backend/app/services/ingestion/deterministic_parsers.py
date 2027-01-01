"""Deterministic financial statement & portfolio parsers with unified pipeline.

Supported parsers:
1. ``mfc_cas_pdf`` — MFCentral Consolidated Account Statement (PDF)
2. ``zerodha`` — Zerodha Console holdings / tradebook (CSV/XLSX)
3. ``groww`` — Groww mutual fund / stocks holdings or statement (CSV/XLSX)
4. ``finboom_csv`` — FinBoom CSV export migration (transactions / holdings)

Pipeline stages:
    file validation -> parser auto-selection -> statement period detection
    -> normalized holdings/transactions schema (Decimal amounts)
    -> deterministic dedupe_hash -> dry-run preview
    -> user confirmation (ImportBatch) -> import history & rollback
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import PurePath
from typing import Any, Literal

import openpyxl
import pdfplumber
from sqlalchemy.orm import Session

from app.models.finance import Asset, Transaction
from app.models.import_batches import ImportBatch

ParserName = Literal["mfc_cas_pdf", "zerodha", "groww", "finboom_csv"]
RecordKind = Literal["holding", "transaction"]

MAX_FILE_BYTES = 10 * 1024 * 1024
ALLOWED_EXTENSIONS = {".csv", ".tsv", ".xlsx", ".xls", ".pdf", ".txt"}

_QUANT_2 = Decimal("0.01")
_QUANT_4 = Decimal("0.0001")

_ISIN_RE = re.compile(r"\b(IN[EF][A-Z0-9]{9})\b", re.IGNORECASE)
_FOLIO_RE = re.compile(r"(?:Folio\s*(?:No\.?|Number)?\s*[:\-]?\s*)([A-Z0-9/\-]{4,32})", re.IGNORECASE)
_PERIOD_RE = re.compile(
    r"(?:Statement\s+Period|Period|From)\s*[:\-]?\s*"
    r"(\d{1,2}[-/\s](?:[A-Za-z]{3,9}|\d{1,2})[-/\s]\d{2,4})"
    r"\s*(?:to|[-–—])\s*"
    r"(\d{1,2}[-/\s](?:[A-Za-z]{3,9}|\d{1,2})[-/\s]\d{2,4})",
    re.IGNORECASE,
)
_AS_ON_RE = re.compile(
    r"(?:As\s+on|Valuation\s+Date|Statement\s+Date)\s*[:\-]?\s*"
    r"(\d{1,2}[-/\s](?:[A-Za-z]{3,9}|\d{1,2})[-/\s]\d{2,4})",
    re.IGNORECASE,
)

_DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%Y/%m/%d",
    "%d-%b-%Y",
    "%d-%B-%Y",
    "%d %b %Y",
    "%d %B %Y",
    "%d/%b/%Y",
    "%d-%b-%y",
    "%d/%m/%y",
    "%d-%m-%y",
    "%m/%d/%Y",
)


class DeterministicParseError(Exception):
    def __init__(self, message: str, *, code: str = "parse_error") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class NormalizedHolding:
    name: str
    asset_class: str
    isin: str | None = None
    symbol: str | None = None
    folio: str | None = None
    units: Decimal = Decimal("0")
    invested_value: Decimal = Decimal("0.00")
    current_value: Decimal = Decimal("0.00")
    average_cost: Decimal | None = None
    current_price: Decimal | None = None
    currency: str = "INR"
    dedupe_hash: str = ""
    raw_meta: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": "holding",
            "name": self.name,
            "asset_class": self.asset_class,
            "isin": self.isin,
            "symbol": self.symbol,
            "folio": self.folio,
            "units": str(self.units),
            "invested_value": str(self.invested_value),
            "current_value": str(self.current_value),
            "average_cost": str(self.average_cost) if self.average_cost is not None else None,
            "current_price": str(self.current_price) if self.current_price is not None else None,
            "currency": self.currency,
            "dedupe_hash": self.dedupe_hash,
        }


@dataclass(frozen=True)
class NormalizedTransaction:
    transaction_date: date
    amount: Decimal
    type: str  # income | expense | transfer | buy | sell
    description: str
    merchant: str | None = None
    category: str = "General"
    subcategory: str | None = None
    symbol: str | None = None
    isin: str | None = None
    units: Decimal | None = None
    price: Decimal | None = None
    account_hint: str | None = None
    external_id: str | None = None
    dedupe_hash: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": "transaction",
            "transaction_date": self.transaction_date.isoformat(),
            "amount": str(self.amount),
            "type": self.type,
            "description": self.description,
            "merchant": self.merchant,
            "category": self.category,
            "subcategory": self.subcategory,
            "symbol": self.symbol,
            "isin": self.isin,
            "units": str(self.units) if self.units is not None else None,
            "price": str(self.price) if self.price is not None else None,
            "account_hint": self.account_hint,
            "external_id": self.external_id,
            "dedupe_hash": self.dedupe_hash,
        }


@dataclass
class DeterministicParseResult:
    parser_name: ParserName
    filename: str
    file_hash: str
    period_start: date | None = None
    period_end: date | None = None
    holdings: list[NormalizedHolding] = field(default_factory=list)
    transactions: list[NormalizedTransaction] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    duplicate_count: int = 0
    duplicate_hashes: list[str] = field(default_factory=list)
    import_batch_id: str | None = None

    @property
    def row_count(self) -> int:
        return len(self.holdings) + len(self.transactions)

    def to_preview_dict(self) -> dict[str, Any]:
        return {
            "parser_name": self.parser_name,
            "filename": self.filename,
            "file_hash": self.file_hash,
            "period_start": self.period_start.isoformat() if self.period_start else None,
            "period_end": self.period_end.isoformat() if self.period_end else None,
            "row_count": self.row_count,
            "duplicate_count": self.duplicate_count,
            "import_batch_id": self.import_batch_id,
            "holdings": [h.to_dict() for h in self.holdings],
            "transactions": [t.to_dict() for t in self.transactions],
            "warnings": list(self.warnings),
        }


# ---------------------------------------------------------------------------
# Helpers: Decimal, Date, Hashing, Tabular extraction
# ---------------------------------------------------------------------------

def to_decimal(value: Any, *, quantize_to: Decimal | None = _QUANT_2, default: Decimal = Decimal("0")) -> Decimal:
    if value is None:
        return default.quantize(quantize_to, rounding=ROUND_HALF_UP) if quantize_to else default
    if isinstance(value, Decimal):
        d = value
    else:
        raw = str(value).strip()
        if not raw or raw in {"-", "--", "N/A", "NA", "null", "None"}:
            return default.quantize(quantize_to, rounding=ROUND_HALF_UP) if quantize_to else default
        negative = False
        if raw.startswith("(") and raw.endswith(")"):
            negative = True
            raw = raw[1:-1].strip()
        raw = raw.replace(",", "").replace("₹", "").replace("Rs.", "").replace("Rs", "").replace("INR", "").strip()
        if raw.endswith(("Dr", "DR")):
            raw = raw[:-2].strip()
        elif raw.endswith(("Cr", "CR")):
            raw = raw[:-2].strip()
        try:
            d = Decimal(raw)
        except InvalidOperation:
            return default.quantize(quantize_to, rounding=ROUND_HALF_UP) if quantize_to else default
        if negative:
            d = -d
    if quantize_to is not None:
        return d.quantize(quantize_to, rounding=ROUND_HALF_UP)
    return d


def parse_date(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raw = str(value or "").strip()
    if not raw:
        return None
    # Strip trailing time component if ISO-ish
    if "T" in raw:
        raw = raw.split("T", 1)[0]
    elif re.match(r"^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}", raw):
        raw = raw.split(" ", 1)[0]
    raw_norm = re.sub(r"\s+", " ", raw)
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(raw_norm, fmt).date()
        except ValueError:
            continue
    return None


def compute_file_hash(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def compute_dedupe_hash(*parts: Any) -> str:
    canonical = "|".join(str(p if p is not None else "").strip().lower() for p in parts)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def compute_holding_dedupe_hash(
    parser_name: str,
    *,
    isin: str | None = None,
    symbol: str | None = None,
    folio: str | None = None,
    name: str = "",
    units: Decimal = Decimal("0"),
    current_value: Decimal = Decimal("0.00"),
    period_end: date | None = None,
) -> str:
    return compute_dedupe_hash(
        "holding",
        parser_name,
        isin or "",
        symbol or "",
        folio or "",
        name,
        f"{units.quantize(_QUANT_4, rounding=ROUND_HALF_UP)}",
        f"{current_value.quantize(_QUANT_2, rounding=ROUND_HALF_UP)}",
        period_end.isoformat() if period_end else "",
    )


def compute_tx_dedupe_hash(
    parser_name: str,
    *,
    tx_date: date,
    amount: Decimal,
    tx_type: str,
    description: str,
    external_id: str | None = None,
    symbol: str | None = None,
    units: Decimal | None = None,
) -> str:
    return compute_dedupe_hash(
        "tx",
        parser_name,
        tx_date.isoformat(),
        f"{amount.quantize(_QUANT_2, rounding=ROUND_HALF_UP)}",
        tx_type,
        description,
        external_id or "",
        symbol or "",
        f"{units.quantize(_QUANT_4, rounding=ROUND_HALF_UP)}" if units is not None else "",
    )


def _norm_header(cell: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (cell or "").strip().lower()).strip()


def validate_upload(filename: str, content: bytes) -> str:
    if not content:
        raise DeterministicParseError("Uploaded file is empty", code="empty_file")
    if len(content) > MAX_FILE_BYTES:
        raise DeterministicParseError("File too large. Maximum size is 10 MB.", code="file_too_large")
    ext = PurePath(filename or "upload.csv").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise DeterministicParseError(f"Unsupported file extension: {ext}", code="unsupported_extension")
    return ext


def _read_tabular_rows(filename: str, content: bytes) -> list[list[str]]:
    ext = PurePath(filename).suffix.lower()
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
        try:
            ws = wb.active
            rows: list[list[str]] = []
            for row in ws.iter_rows(values_only=True):
                cells = [str(c).strip() if c is not None else "" for c in row]
                if any(cells):
                    rows.append(cells)
            return rows
        finally:
            wb.close()
    text = content.decode("utf-8-sig", errors="replace")
    delim = "\t" if ext == ".tsv" else ","
    reader = csv.reader(io.StringIO(text), delimiter=delim)
    return [[c.strip() for c in r] for r in reader if any(c.strip() for c in r)]


def _extract_pdf_text(content: bytes) -> str:
    with pdfplumber.open(io.BytesIO(content)) as pdf:
        pages_text: list[str] = []
        for page in pdf.pages:
            t = page.extract_text() or ""
            if t:
                pages_text.append(t)
        return "\n".join(pages_text)


def detect_statement_period(text: str) -> tuple[date | None, date | None]:
    m = _PERIOD_RE.search(text)
    if m:
        start = parse_date(m.group(1))
        end = parse_date(m.group(2))
        if start or end:
            return start, end
    m_as_on = _AS_ON_RE.search(text)
    if m_as_on:
        d = parse_date(m_as_on.group(1))
        if d:
            return d, d
    return None, None


def _find_header_row(rows: list[list[str]], expected_tokens: set[str], *, min_hits: int = 2) -> int:
    best_idx = 0
    best_hits = 0
    for idx, row in enumerate(rows[:25]):
        normed = {_norm_header(c) for c in row if c.strip()}
        hits = sum(1 for tok in expected_tokens if any(tok in h for h in normed))
        if hits > best_hits:
            best_hits = hits
            best_idx = idx
    return best_idx if best_hits >= min_hits else 0


def _col_index(headers: list[str], *candidates: str) -> int | None:
    normed = [_norm_header(h) for h in headers]
    for cand in candidates:
        c = _norm_header(cand)
        for i, h in enumerate(normed):
            if h == c:
                return i
    for cand in candidates:
        c = _norm_header(cand)
        for i, h in enumerate(normed):
            if c in h:
                return i
    return None


def _cell(row: list[str], idx: int | None) -> str:
    if idx is None or idx >= len(row):
        return ""
    return row[idx].strip()


# ---------------------------------------------------------------------------
# Parser auto-selection
# ---------------------------------------------------------------------------

def detect_parser(filename: str, content: bytes) -> ParserName | None:
    """Return the deterministic parser name if content matches a known format, else None."""
    ext = PurePath(filename or "").suffix.lower()
    fname_low = (filename or "").lower()

    if ext == ".pdf" or content[:4] == b"%PDF":
        try:
            text = _extract_pdf_text(content)
        except Exception:
            return None
        low = text.lower()
        if any(
            marker in low
            for marker in (
                "mfcentral",
                "consolidated account statement",
                "cams",
                "kfintech",
                "folio no",
            )
        ):
            return "mfc_cas_pdf"
        return None

    if ext not in {".csv", ".tsv", ".xlsx", ".txt"}:
        return None

    try:
        rows = _read_tabular_rows(filename, content)
    except Exception:
        return None
    if not rows:
        return None

    sample_text = " ".join(" ".join(r) for r in rows[:15]).lower()
    header_joined = " ".join(_norm_header(c) for r in rows[:10] for c in r)

    # FinBoom CSV migration
    if "finboom" in fname_low or "finboom" in sample_text:
        return "finboom_csv"
    if (
        "finboom" not in sample_text
        and "account name" in header_joined
        and "transaction type" in header_joined
        and "subcategory" in header_joined
        and ("notes" in header_joined or "tags" in header_joined)
    ):
        return "finboom_csv"

    # Zerodha Console holdings / tradebook
    if "zerodha" in fname_low or "zerodha" in sample_text or "kite" in sample_text:
        return "zerodha"
    if (
        "instrument" in header_joined
        and ("qty" in header_joined or "quantity" in header_joined)
        and ("avg cost" in header_joined or "cur val" in header_joined or "ltp" in header_joined)
    ):
        return "zerodha"
    if (
        "trade id" in header_joined
        and "order id" in header_joined
        and "symbol" in header_joined
        and "trade type" in header_joined
    ):
        return "zerodha"

    # Groww MF / stocks holdings or statement
    if "groww" in fname_low or "groww" in sample_text:
        return "groww"
    if (
        ("scheme name" in header_joined and ("folio" in header_joined or "amc" in header_joined))
        or ("stock name" in header_joined and "average buy price" in header_joined)
        or ("groww" in header_joined)
    ):
        return "groww"

    return None


# ---------------------------------------------------------------------------
# 1. MFCentral CAS PDF parser
# ---------------------------------------------------------------------------

def parse_mfc_cas_pdf(filename: str, content: bytes) -> DeterministicParseResult:
    file_hash = compute_file_hash(content)
    text = _extract_pdf_text(content)
    period_start, period_end = detect_statement_period(text)
    holdings: list[NormalizedHolding] = []
    warnings: list[str] = []

    current_folio: str | None = None
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]

    # Pattern for holding summary line:
    # e.g. "Parag Parikh Flexi Cap Fund - Direct Plan Growth | INF879O01027 | Units: 120.500 | Cost: 65000.00 | Value: 88450.25"
    # or tabular whitespace-separated: "<scheme> <ISIN> <units> <cost> <value>"
    kv_line_re = re.compile(
        r"units?\s*[:\-]?\s*([\d,]+\.?\d*).*?"
        r"(?:cost|invested)\s*[:\-]?\s*(?:₹|Rs\.?)?\s*([\d,]+\.?\d*).*?"
        r"(?:value|current|valuation|mkt\s*val)\s*[:\-]?\s*(?:₹|Rs\.?)?\s*([\d,]+\.?\d*)",
        re.IGNORECASE,
    )
    trailing_nums_re = re.compile(
        r"([\d,]+\.?\d+)\s+([\d,]+\.?\d+)\s+([\d,]+\.?\d+)\s*$"
    )

    for i, line in enumerate(lines):
        folio_match = _FOLIO_RE.search(line)
        if folio_match:
            current_folio = folio_match.group(1).strip()

        isin_match = _ISIN_RE.search(line)
        if not isin_match:
            continue
        isin = isin_match.group(1).upper()

        # Scheme name is usually text before ISIN (or previous line)
        before_isin = line[: isin_match.start()].strip(" |-:,")
        before_isin = re.sub(r"\bISIN\b[:\s\-]*$", "", before_isin, flags=re.IGNORECASE).strip(" |-:,")
        if not before_isin and i > 0:
            before_isin = lines[i - 1].strip(" |-:,")
        name = before_isin or isin

        units = Decimal("0")
        invested = Decimal("0.00")
        current = Decimal("0.00")

        search_blob = line
        if i + 1 < len(lines) and not _ISIN_RE.search(lines[i + 1]):
            search_blob = f"{line} {lines[i + 1]}"

        kv = kv_line_re.search(search_blob)
        if kv:
            units = to_decimal(kv.group(1), quantize_to=_QUANT_4)
            invested = to_decimal(kv.group(2), quantize_to=_QUANT_2)
            current = to_decimal(kv.group(3), quantize_to=_QUANT_2)
        else:
            tail = trailing_nums_re.search(line)
            if not tail and i + 1 < len(lines):
                tail = trailing_nums_re.search(lines[i + 1])
            if tail:
                units = to_decimal(tail.group(1), quantize_to=_QUANT_4)
                invested = to_decimal(tail.group(2), quantize_to=_QUANT_2)
                current = to_decimal(tail.group(3), quantize_to=_QUANT_2)

        avg_cost = (invested / units).quantize(_QUANT_4, rounding=ROUND_HALF_UP) if units > 0 and invested > 0 else None
        nav = (current / units).quantize(_QUANT_4, rounding=ROUND_HALF_UP) if units > 0 and current > 0 else None
        dedupe = compute_holding_dedupe_hash(
            "mfc_cas_pdf",
            isin=isin,
            folio=current_folio,
            name=name,
            units=units,
            current_value=current,
            period_end=period_end,
        )
        holdings.append(
            NormalizedHolding(
                name=name,
                asset_class="Mutual Fund",
                isin=isin,
                folio=current_folio,
                units=units,
                invested_value=invested,
                current_value=current,
                average_cost=avg_cost,
                current_price=nav,
                dedupe_hash=dedupe,
            )
        )

    if not holdings:
        warnings.append("No mutual fund ISIN holdings lines detected in CAS PDF")

    return DeterministicParseResult(
        parser_name="mfc_cas_pdf",
        filename=filename,
        file_hash=file_hash,
        period_start=period_start,
        period_end=period_end,
        holdings=holdings,
        warnings=warnings,
    )


# ---------------------------------------------------------------------------
# 2. Zerodha Console holdings / tradebook CSV/XLSX parser
# ---------------------------------------------------------------------------

def parse_zerodha(filename: str, content: bytes) -> DeterministicParseResult:
    file_hash = compute_file_hash(content)
    rows = _read_tabular_rows(filename, content)
    if not rows:
        raise DeterministicParseError("Empty Zerodha file", code="empty_file")

    meta_text = "\n".join(" ".join(r) for r in rows[:8])
    period_start, period_end = detect_statement_period(meta_text)

    hdr_idx = _find_header_row(
        rows,
        {"instrument", "symbol", "qty", "quantity", "avg cost", "ltp", "cur val", "trade date", "trade type", "order id"},
    )
    headers = rows[hdr_idx]
    data_rows = rows[hdr_idx + 1 :]
    normed = [_norm_header(h) for h in headers]

    is_tradebook = any("trade type" in h or "trade id" in h for h in normed)
    holdings: list[NormalizedHolding] = []
    transactions: list[NormalizedTransaction] = []

    if is_tradebook:
        c_symbol = _col_index(headers, "symbol", "instrument")
        c_isin = _col_index(headers, "isin")
        c_date = _col_index(headers, "trade date", "date", "order execution time")
        c_type = _col_index(headers, "trade type", "type")
        c_qty = _col_index(headers, "quantity", "qty")
        c_price = _col_index(headers, "price", "avg price")
        c_trade_id = _col_index(headers, "trade id", "order id")
        dates: list[date] = []
        for row in data_rows:
            sym = _cell(row, c_symbol)
            if not sym:
                continue
            tx_dt = parse_date(_cell(row, c_date))
            if not tx_dt:
                continue
            dates.append(tx_dt)
            qty = to_decimal(_cell(row, c_qty), quantize_to=_QUANT_4)
            price = to_decimal(_cell(row, c_price), quantize_to=_QUANT_4)
            amt = (qty * price).quantize(_QUANT_2, rounding=ROUND_HALF_UP)
            t_type = _cell(row, c_type).lower()
            norm_type = "buy" if "buy" in t_type else ("sell" if "sell" in t_type else "expense")
            ext_id = _cell(row, c_trade_id) or None
            isin = _cell(row, c_isin).upper() or None
            desc = f"Zerodha {norm_type.upper()} {sym}"
            dedupe = compute_tx_dedupe_hash(
                "zerodha",
                tx_date=tx_dt,
                amount=amt,
                tx_type=norm_type,
                description=desc,
                external_id=ext_id,
                symbol=sym,
                units=qty,
            )
            transactions.append(
                NormalizedTransaction(
                    transaction_date=tx_dt,
                    amount=amt,
                    type=norm_type,
                    description=desc,
                    merchant="Zerodha",
                    category="Investment",
                    symbol=sym,
                    isin=isin,
                    units=qty,
                    price=price,
                    account_hint="Zerodha",
                    external_id=ext_id,
                    dedupe_hash=dedupe,
                )
            )
        if not period_start and dates:
            period_start = min(dates)
        if not period_end and dates:
            period_end = max(dates)
    else:
        c_inst = _col_index(headers, "instrument", "symbol", "scrip")
        c_isin = _col_index(headers, "isin")
        c_qty = _col_index(headers, "qty", "quantity")
        c_avg = _col_index(headers, "avg cost", "average price", "avg price")
        c_ltp = _col_index(headers, "ltp", "last price", "current price")
        c_cur = _col_index(headers, "cur val", "current value")
        for row in data_rows:
            sym = _cell(row, c_inst)
            if not sym or sym.lower().startswith("total"):
                continue
            qty = to_decimal(_cell(row, c_qty), quantize_to=_QUANT_4)
            avg = to_decimal(_cell(row, c_avg), quantize_to=_QUANT_4)
            ltp = to_decimal(_cell(row, c_ltp), quantize_to=_QUANT_4)
            cur = to_decimal(_cell(row, c_cur), quantize_to=_QUANT_2)
            if cur == 0 and qty > 0 and ltp > 0:
                cur = (qty * ltp).quantize(_QUANT_2, rounding=ROUND_HALF_UP)
            inv = (qty * avg).quantize(_QUANT_2, rounding=ROUND_HALF_UP) if qty > 0 and avg > 0 else cur
            isin = _cell(row, c_isin).upper() or None
            asset_class = "Mutual Fund" if isin and isin.startswith("INF") else "Stocks"
            dedupe = compute_holding_dedupe_hash(
                "zerodha",
                isin=isin,
                symbol=sym,
                name=sym,
                units=qty,
                current_value=cur,
                period_end=period_end,
            )
            holdings.append(
                NormalizedHolding(
                    name=sym,
                    asset_class=asset_class,
                    isin=isin,
                    symbol=sym,
                    units=qty,
                    invested_value=inv,
                    current_value=cur,
                    average_cost=avg if avg > 0 else None,
                    current_price=ltp if ltp > 0 else None,
                    dedupe_hash=dedupe,
                )
            )

    return DeterministicParseResult(
        parser_name="zerodha",
        filename=filename,
        file_hash=file_hash,
        period_start=period_start,
        period_end=period_end,
        holdings=holdings,
        transactions=transactions,
    )


# ---------------------------------------------------------------------------
# 3. Groww MF / stocks holdings or statement CSV/XLSX parser
# ---------------------------------------------------------------------------

def parse_groww(filename: str, content: bytes) -> DeterministicParseResult:
    file_hash = compute_file_hash(content)
    rows = _read_tabular_rows(filename, content)
    if not rows:
        raise DeterministicParseError("Empty Groww file", code="empty_file")

    meta_text = "\n".join(" ".join(r) for r in rows[:8])
    period_start, period_end = detect_statement_period(meta_text)

    hdr_idx = _find_header_row(
        rows,
        {"scheme name", "stock name", "isin", "units", "quantity", "invested value", "current value", "folio", "avg buy price"},
    )
    headers = rows[hdr_idx]
    data_rows = rows[hdr_idx + 1 :]
    normed = [_norm_header(h) for h in headers]

    is_statement = any("transaction type" in h or "execution date" in h for h in normed)
    holdings: list[NormalizedHolding] = []
    transactions: list[NormalizedTransaction] = []

    if is_statement:
        c_name = _col_index(headers, "scheme name", "stock name", "fund name", "symbol")
        c_date = _col_index(headers, "execution date", "date", "order date")
        c_type = _col_index(headers, "transaction type", "type")
        c_amt = _col_index(headers, "amount", "value")
        c_units = _col_index(headers, "units", "quantity", "qty")
        c_nav = _col_index(headers, "nav", "price")
        dates: list[date] = []
        for row in data_rows:
            name = _cell(row, c_name)
            tx_dt = parse_date(_cell(row, c_date))
            if not name or not tx_dt:
                continue
            dates.append(tx_dt)
            amt = to_decimal(_cell(row, c_amt), quantize_to=_QUANT_2)
            units = to_decimal(_cell(row, c_units), quantize_to=_QUANT_4) if c_units is not None else None
            nav = to_decimal(_cell(row, c_nav), quantize_to=_QUANT_4) if c_nav is not None else None
            t_type = _cell(row, c_type).lower()
            norm_type = "buy" if ("buy" in t_type or "purchase" in t_type or "sip" in t_type) else ("sell" if ("sell" in t_type or "redeem" in t_type) else "expense")
            desc = f"Groww {norm_type.upper()} {name}"
            dedupe = compute_tx_dedupe_hash(
                "groww",
                tx_date=tx_dt,
                amount=amt,
                tx_type=norm_type,
                description=desc,
                symbol=name,
                units=units,
            )
            transactions.append(
                NormalizedTransaction(
                    transaction_date=tx_dt,
                    amount=amt,
                    type=norm_type,
                    description=desc,
                    merchant="Groww",
                    category="Investment",
                    symbol=name,
                    units=units,
                    price=nav,
                    account_hint="Groww",
                    dedupe_hash=dedupe,
                )
            )
        if not period_start and dates:
            period_start = min(dates)
        if not period_end and dates:
            period_end = max(dates)
    else:
        c_name = _col_index(headers, "scheme name", "stock name", "fund name", "name", "instrument")
        c_isin = _col_index(headers, "isin")
        c_folio = _col_index(headers, "folio", "folio no", "folio number")
        c_units = _col_index(headers, "units", "quantity", "qty")
        c_inv = _col_index(headers, "invested value", "invested amount", "total invested")
        c_cur = _col_index(headers, "current value", "closing value", "present value")
        c_avg = _col_index(headers, "average buy price", "avg buy price", "avg cost", "average nav")
        c_ltp = _col_index(headers, "closing price", "current nav", "ltp", "nav")
        is_mf = any("scheme" in h or "folio" in h or "amc" in h or "nav" in h for h in normed)
        for row in data_rows:
            name = _cell(row, c_name)
            if not name or name.lower().startswith("total"):
                continue
            isin = _cell(row, c_isin).upper() or None
            folio = _cell(row, c_folio) or None
            units = to_decimal(_cell(row, c_units), quantize_to=_QUANT_4)
            inv = to_decimal(_cell(row, c_inv), quantize_to=_QUANT_2)
            cur = to_decimal(_cell(row, c_cur), quantize_to=_QUANT_2)
            avg = to_decimal(_cell(row, c_avg), quantize_to=_QUANT_4) if c_avg is not None else None
            ltp = to_decimal(_cell(row, c_ltp), quantize_to=_QUANT_4) if c_ltp is not None else None
            if inv == 0 and avg and units > 0:
                inv = (units * avg).quantize(_QUANT_2, rounding=ROUND_HALF_UP)
            if cur == 0 and ltp and units > 0:
                cur = (units * ltp).quantize(_QUANT_2, rounding=ROUND_HALF_UP)
            asset_class = "Mutual Fund" if (is_mf or (isin and isin.startswith("INF"))) else "Stocks"
            dedupe = compute_holding_dedupe_hash(
                "groww",
                isin=isin,
                folio=folio,
                name=name,
                units=units,
                current_value=cur,
                period_end=period_end,
            )
            holdings.append(
                NormalizedHolding(
                    name=name,
                    asset_class=asset_class,
                    isin=isin,
                    folio=folio,
                    units=units,
                    invested_value=inv,
                    current_value=cur,
                    average_cost=avg,
                    current_price=ltp,
                    dedupe_hash=dedupe,
                )
            )

    return DeterministicParseResult(
        parser_name="groww",
        filename=filename,
        file_hash=file_hash,
        period_start=period_start,
        period_end=period_end,
        holdings=holdings,
        transactions=transactions,
    )


# ---------------------------------------------------------------------------
# 4. FinBoom CSV migration parser
# ---------------------------------------------------------------------------

def parse_finboom_csv(filename: str, content: bytes) -> DeterministicParseResult:
    file_hash = compute_file_hash(content)
    rows = _read_tabular_rows(filename, content)
    if not rows:
        raise DeterministicParseError("Empty FinBoom CSV", code="empty_file")

    meta_text = "\n".join(" ".join(r) for r in rows[:5])
    period_start, period_end = detect_statement_period(meta_text)

    hdr_idx = _find_header_row(
        rows,
        {"date", "amount", "category", "account", "type", "description", "notes", "isin", "current value"},
    )
    headers = rows[hdr_idx]
    data_rows = rows[hdr_idx + 1 :]
    normed = [_norm_header(h) for h in headers]

    is_holdings = any("current value" in h or "asset name" in h or "isin" in h for h in normed)
    holdings: list[NormalizedHolding] = []
    transactions: list[NormalizedTransaction] = []
    dates: list[date] = []

    if is_holdings:
        c_name = _col_index(headers, "asset name", "name", "instrument", "scheme")
        c_class = _col_index(headers, "asset class", "category", "type")
        c_isin = _col_index(headers, "isin")
        c_sym = _col_index(headers, "symbol", "ticker")
        c_folio = _col_index(headers, "folio")
        c_units = _col_index(headers, "units", "quantity", "qty")
        c_inv = _col_index(headers, "invested value", "invested", "cost basis")
        c_cur = _col_index(headers, "current value", "value", "amount")
        for row in data_rows:
            name = _cell(row, c_name)
            if not name:
                continue
            isin = _cell(row, c_isin).upper() or None
            sym = _cell(row, c_sym) or None
            folio = _cell(row, c_folio) or None
            units = to_decimal(_cell(row, c_units), quantize_to=_QUANT_4)
            inv = to_decimal(_cell(row, c_inv), quantize_to=_QUANT_2)
            cur = to_decimal(_cell(row, c_cur), quantize_to=_QUANT_2)
            asset_class = _cell(row, c_class) or "Other"
            dedupe = compute_holding_dedupe_hash(
                "finboom_csv",
                isin=isin,
                symbol=sym,
                folio=folio,
                name=name,
                units=units,
                current_value=cur,
                period_end=period_end,
            )
            holdings.append(
                NormalizedHolding(
                    name=name,
                    asset_class=asset_class,
                    isin=isin,
                    symbol=sym,
                    folio=folio,
                    units=units,
                    invested_value=inv,
                    current_value=cur,
                    dedupe_hash=dedupe,
                )
            )
    else:
        c_date = _col_index(headers, "date", "transaction date", "txn date")
        c_amt = _col_index(headers, "amount", "value")
        c_type = _col_index(headers, "transaction type", "type")
        c_cat = _col_index(headers, "category", "main category")
        c_sub = _col_index(headers, "subcategory", "sub category")
        c_merch = _col_index(headers, "merchant", "payee", "title")
        c_desc = _col_index(headers, "description", "notes", "narration")
        c_acc = _col_index(headers, "account name", "account", "wallet")
        c_ext = _col_index(headers, "id", "reference", "ref id", "external id")

        for row in data_rows:
            tx_dt = parse_date(_cell(row, c_date))
            if not tx_dt:
                continue
            dates.append(tx_dt)
            raw_amt = to_decimal(_cell(row, c_amt), quantize_to=_QUANT_2)
            raw_type = _cell(row, c_type).lower()
            if raw_type in {"income", "credit", "cr"}:
                norm_type = "income"
            elif raw_type in {"transfer", "self"}:
                norm_type = "transfer"
            elif raw_type in {"expense", "debit", "dr"}:
                norm_type = "expense"
            else:
                norm_type = "income" if raw_amt > 0 else "expense"
            amt = abs(raw_amt).quantize(_QUANT_2, rounding=ROUND_HALF_UP)
            merchant = _cell(row, c_merch) or None
            desc = _cell(row, c_desc) or merchant or "FinBoom Import"
            category = _cell(row, c_cat) or "General"
            subcategory = _cell(row, c_sub) or None
            account_hint = _cell(row, c_acc) or None
            ext_id = _cell(row, c_ext) or None
            dedupe = compute_tx_dedupe_hash(
                "finboom_csv",
                tx_date=tx_dt,
                amount=amt,
                tx_type=norm_type,
                description=desc,
                external_id=ext_id,
            )
            transactions.append(
                NormalizedTransaction(
                    transaction_date=tx_dt,
                    amount=amt,
                    type=norm_type,
                    description=desc,
                    merchant=merchant,
                    category=category,
                    subcategory=subcategory,
                    account_hint=account_hint,
                    external_id=ext_id,
                    dedupe_hash=dedupe,
                )
            )
        if not period_start and dates:
            period_start = min(dates)
        if not period_end and dates:
            period_end = max(dates)

    return DeterministicParseResult(
        parser_name="finboom_csv",
        filename=filename,
        file_hash=file_hash,
        period_start=period_start,
        period_end=period_end,
        holdings=holdings,
        transactions=transactions,
    )


_PARSER_DISPATCH = {
    "mfc_cas_pdf": parse_mfc_cas_pdf,
    "zerodha": parse_zerodha,
    "groww": parse_groww,
    "finboom_csv": parse_finboom_csv,
}


# ---------------------------------------------------------------------------
# Unified pipeline: validate -> select -> parse -> dedupe -> batch -> rollback
# ---------------------------------------------------------------------------

def run_deterministic_pipeline(
    db: Session,
    user_id: str,
    *,
    filename: str,
    content: bytes,
    parser_name: ParserName | None = None,
    existing_hashes: set[str] | None = None,
    record_batch: bool = True,
) -> DeterministicParseResult | None:
    """Run the unified deterministic ingestion pipeline.

    Returns ``None`` if no deterministic parser matches (caller should fall back
    to the existing Jev AI / OCR pipeline).
    """
    validate_upload(filename, content)
    selected = parser_name or detect_parser(filename, content)
    if selected is None or selected not in _PARSER_DISPATCH:
        return None

    result = _PARSER_DISPATCH[selected](filename, content)

    # Deduplication against existing DB transactions (and optional supplied hash set)
    seen_hashes: set[str] = set(existing_hashes or set())
    if result.transactions:
        tx_hashes = [t.dedupe_hash for t in result.transactions if t.dedupe_hash]
        if tx_hashes:
            existing_tx = (
                db.query(Transaction.dedupe_hash)
                .filter(Transaction.user_id == user_id, Transaction.dedupe_hash.in_(tx_hashes))
                .all()
            )
            seen_hashes.update(r[0] for r in existing_tx if r[0])

    # Check previously committed batch metadata hashes for holdings deduplication
    if result.holdings:
        prev_batches = (
            db.query(ImportBatch.metadata_json)
            .filter(
                ImportBatch.user_id == user_id,
                ImportBatch.status == "committed",
                ImportBatch.parser_name == result.parser_name,
            )
            .all()
        )
        for (meta_raw,) in prev_batches:
            if not meta_raw:
                continue
            try:
                meta = json.loads(meta_raw)
                seen_hashes.update(meta.get("dedupe_hashes") or [])
            except (json.JSONDecodeError, TypeError):
                continue

    dup_hashes: list[str] = []
    batch_local_seen: set[str] = set()
    for row in [*result.holdings, *result.transactions]:
        h = row.dedupe_hash
        if not h:
            continue
        if h in seen_hashes or h in batch_local_seen:
            dup_hashes.append(h)
        else:
            batch_local_seen.add(h)

    result.duplicate_hashes = dup_hashes
    result.duplicate_count = len(dup_hashes)

    if record_batch:
        batch = ImportBatch(
            id=uuid.uuid4(),
            user_id=user_id,
            parser_name=result.parser_name,
            filename=result.filename,
            file_hash=result.file_hash,
            period_start=result.period_start,
            period_end=result.period_end,
            row_count=result.row_count,
            duplicate_count=result.duplicate_count,
            status="preview",
            metadata_json=json.dumps(
                {
                    "dedupe_hashes": [r.dedupe_hash for r in [*result.holdings, *result.transactions] if r.dedupe_hash],
                    "holdings_count": len(result.holdings),
                    "transactions_count": len(result.transactions),
                    "warnings": result.warnings,
                }
            ),
        )
        db.add(batch)
        db.commit()
        db.refresh(batch)
        result.import_batch_id = str(batch.id)

    return result


def commit_deterministic_result(
    db: Session,
    user_id: str,
    result: DeterministicParseResult,
) -> dict[str, Any]:
    """Commit parsed holdings and transactions idempotently, linked to an ImportBatch."""
    batch: ImportBatch | None = None
    if result.import_batch_id:
        batch = (
            db.query(ImportBatch)
            .filter(ImportBatch.id == uuid.UUID(result.import_batch_id), ImportBatch.user_id == user_id)
            .first()
        )
    if batch is None:
        batch = ImportBatch(
            id=uuid.uuid4(),
            user_id=user_id,
            parser_name=result.parser_name,
            filename=result.filename,
            file_hash=result.file_hash,
            period_start=result.period_start,
            period_end=result.period_end,
            row_count=result.row_count,
            duplicate_count=result.duplicate_count,
            status="preview",
            metadata_json=json.dumps(
                {
                    "dedupe_hashes": [r.dedupe_hash for r in [*result.holdings, *result.transactions] if r.dedupe_hash],
                }
            ),
        )
        db.add(batch)
        db.flush()
        result.import_batch_id = str(batch.id)

    dup_set = set(result.duplicate_hashes)
    inserted_tx = 0
    inserted_assets = 0
    skipped_dups = 0
    seen_now: set[str] = set()

    existing_tx_hashes: set[str] = set()
    tx_hashes = [t.dedupe_hash for t in result.transactions if t.dedupe_hash]
    if tx_hashes:
        existing_tx_hashes = {
            r[0]
            for r in db.query(Transaction.dedupe_hash)
            .filter(Transaction.user_id == user_id, Transaction.dedupe_hash.in_(tx_hashes))
            .all()
            if r[0]
        }

    for t in result.transactions:
        if t.dedupe_hash in dup_set or t.dedupe_hash in existing_tx_hashes or t.dedupe_hash in seen_now:
            skipped_dups += 1
            continue
        seen_now.add(t.dedupe_hash)
        db.add(
            Transaction(
                user_id=user_id,
                amount=t.amount,
                type=t.type if t.type in {"income", "expense", "transfer"} else "expense",
                category=t.category,
                subcategory=t.subcategory,
                merchant=t.merchant,
                description=t.description,
                transaction_date=t.transaction_date,
                source=result.parser_name,
                external_id=t.external_id,
                dedupe_hash=t.dedupe_hash,
                import_batch_id=batch.id,
            )
        )
        inserted_tx += 1

    for h in result.holdings:
        if h.dedupe_hash in dup_set or h.dedupe_hash in seen_now:
            skipped_dups += 1
            continue
        seen_now.add(h.dedupe_hash)
        db.add(
            Asset(
                user_id=user_id,
                name=h.name,
                asset_class=h.asset_class,
                current_value=h.current_value,
                invested_value=h.invested_value,
                isin=h.isin,
                symbol=h.symbol,
                folio=h.folio,
                units=h.units,
                currency=h.currency,
                import_batch_id=batch.id,
            )
        )
        inserted_assets += 1

    batch.status = "committed"
    batch.duplicate_count = skipped_dups
    batch.committed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(batch)

    return {
        "import_batch_id": str(batch.id),
        "parser_name": batch.parser_name,
        "inserted_transactions": inserted_tx,
        "inserted_holdings": inserted_assets,
        "skipped_duplicates": skipped_dups,
        "status": batch.status,
    }


def list_import_batches(db: Session, user_id: str, *, limit: int = 50) -> list[dict[str, Any]]:
    rows = (
        db.query(ImportBatch)
        .filter(ImportBatch.user_id == user_id)
        .order_by(ImportBatch.created_at.desc())
        .limit(max(1, min(limit, 200)))
        .all()
    )
    return [
        {
            "id": str(b.id),
            "parser_name": b.parser_name,
            "filename": b.filename,
            "file_hash": b.file_hash,
            "period_start": b.period_start.isoformat() if b.period_start else None,
            "period_end": b.period_end.isoformat() if b.period_end else None,
            "row_count": b.row_count,
            "duplicate_count": b.duplicate_count,
            "status": b.status,
            "created_at": b.created_at.isoformat() if b.created_at else None,
            "committed_at": b.committed_at.isoformat() if b.committed_at else None,
            "rolled_back_at": b.rolled_back_at.isoformat() if b.rolled_back_at else None,
        }
        for b in rows
    ]


def rollback_import_batch(db: Session, user_id: str, batch_id: str) -> dict[str, Any]:
    """Transactionally delete all transactions and assets from a batch for user_id."""
    try:
        parsed_id = uuid.UUID(str(batch_id))
    except (ValueError, TypeError) as exc:
        raise DeterministicParseError("Invalid batch_id", code="invalid_batch_id") from exc

    batch = (
        db.query(ImportBatch)
        .filter(ImportBatch.id == parsed_id, ImportBatch.user_id == user_id)
        .first()
    )
    if not batch:
        raise DeterministicParseError("Import batch not found", code="not_found")

    deleted_tx = (
        db.query(Transaction)
        .filter(Transaction.user_id == user_id, Transaction.import_batch_id == parsed_id)
        .delete(synchronize_session=False)
    )
    deleted_assets = (
        db.query(Asset)
        .filter(Asset.user_id == user_id, Asset.import_batch_id == parsed_id)
        .delete(synchronize_session=False)
    )
    batch.status = "rolled_back"
    batch.rolled_back_at = datetime.now(timezone.utc)
    db.commit()

    return {
        "batch_id": str(batch.id),
        "status": batch.status,
        "deleted_transactions": int(deleted_tx or 0),
        "deleted_assets": int(deleted_assets or 0),
        "rolled_back_at": batch.rolled_back_at.isoformat() if batch.rolled_back_at else None,
    }
