"""Extract CSV/TSV/TXT/XLSX/XLS/PDF into TabularDocument."""

from __future__ import annotations

import csv
from html.parser import HTMLParser
import io
import json
from pathlib import PurePath
import re
from typing import Literal
import xml.etree.ElementTree as ET
import zipfile

from app.services.ingestion.canonical_models import TabularDocument, TabularFormat, TabularSheet

SheetKind = Literal["transactions", "holdings", "unknown", "empty"]
from app.services.ingestion.limits import (
    ALLOWED_EXTENSIONS,
    MAX_CELLS_TOTAL,
    MAX_ROWS_PER_SHEET,
    MAX_SHEETS,
    MAX_UPLOAD_BYTES,
)

HEADER_KEYWORDS = frozenset(
    {
        "date",
        "time",
        "period",
        "txn",
        "narration",
        "description",
        "particulars",
        "merchant",
        "payee",
        "debit",
        "credit",
        "amount",
        "withdrawal",
        "deposit",
        "account",
        "source",
        "balance",
        "reference",
        "utr",
    }
)

TRANSACTION_COLUMN_KEYWORDS = frozenset(
    {"debit", "credit", "amount", "withdrawal", "deposit", "narration", "description", "particulars"}
)

HOLDINGS_KEYWORDS = frozenset(
    {
        "isin",
        "symbol",
        "scrip",
        "quantity",
        "qty",
        "units",
        "nav",
        "price",
        "unit price",
        "holding",
        "folio",
        "asset class",
        "current value",
        "invested value",
    }
)

_DATEISH = re.compile(r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$")

INSTRUCTION_SHEET_NAMES = frozenset(
    {"readme", "instructions", "help", "cover", "summary", "index", "disclaimer", "notes"}
)


class TabularExtractError(Exception):
    def __init__(self, message: str, *, code: str = "extract_failed"):
        super().__init__(message)
        self.code = code


def _cell_str(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _detect_delimiter(sample: str) -> str:
    delimiter = ","
    if "\t" in sample and sample.count("\t") > sample.count(","):
        delimiter = "\t"
    elif ";" in sample and sample.count(";") > sample.count(","):
        delimiter = ";"
    elif "|" in sample and sample.count("|") > sample.count(","):
        delimiter = "|"
    return delimiter


def _parse_delimited_text(text: str, *, delimiter: str | None = None) -> list[list[str]]:
    sample = text[:4000]
    delim = delimiter or _detect_delimiter(sample)
    reader = csv.reader(io.StringIO(text), delimiter=delim)
    return [[cell.strip() for cell in row] for row in reader]


def _looks_like_value(cell: str) -> bool:
    s = cell.replace(",", "").replace("₹", "").strip()
    if s.startswith("(") and s.endswith(")"):
        s = s[1:-1].strip()
    if _DATEISH.match(s):
        return True
    try:
        float(s)
        return True
    except ValueError:
        return False


def _header_row_text(cells: list[str]) -> str:
    return " ".join(c.lower().replace("_", " ") for c in cells)


def _find_header_index(rows: list[list[str]], *, scan_limit: int = 25) -> int:
    """Pick the row that best resembles a table header (not intro prose or a data row)."""
    best_idx = 0
    best_score = 0.0
    for idx, row in enumerate(rows[:scan_limit]):
        cells = [str(c).strip() for c in row if str(c).strip()]
        if not cells:
            continue
        row_str = _header_row_text(cells)
        hits = sum(1 for kw in HEADER_KEYWORDS if kw in row_str)
        col_bonus = 2 if len(cells) >= 3 else 0
        tx_bonus = 2 if sum(1 for kw in TRANSACTION_COLUMN_KEYWORDS if kw in row_str) >= 2 else 0
        holdings_bonus = 2 if sum(1 for kw in HOLDINGS_KEYWORDS if kw in row_str) >= 2 else 0
        date_amount_bonus = (
            2
            if any(k in row_str for k in ("date", "period", "txn"))
            and any(k in row_str for k in ("amount", "debit", "credit"))
            else 0
        )
        value_cells = sum(1 for c in cells if _looks_like_value(c))
        data_penalty = 4 if len(cells) >= 3 and value_cells >= 2 and value_cells * 2 >= len(cells) else 0
        score = hits + col_bonus + tx_bonus + holdings_bonus + date_amount_bonus - data_penalty
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx


def _row_has_data(row: list[str]) -> bool:
    return any(str(c).strip() for c in row)


def _score_sheet(name: str, rows: list[list[str]]) -> tuple[float, int, SheetKind]:
    if not rows or not any(_row_has_data(r) for r in rows):
        return 0.0, 0, "empty"

    lower_name = (name or "").strip().lower()
    if lower_name in INSTRUCTION_SHEET_NAMES:
        base_penalty = 0.15
    else:
        base_penalty = 0.0

    header_idx = _find_header_index(rows)
    header_cells = _header_row_text([str(c).strip() for c in rows[header_idx] if str(c).strip()]) if header_idx < len(rows) else ""

    tx_hits = sum(1 for kw in TRANSACTION_COLUMN_KEYWORDS if kw in header_cells)
    date_hit = 1 if any(k in header_cells for k in ("date", "period", "txn date", "value date")) else 0
    amount_hit = 1 if any(k in header_cells for k in ("amount", "debit", "credit", "withdrawal", "deposit")) else 0
    holdings_hits = sum(1 for kw in HOLDINGS_KEYWORDS if kw in header_cells)

    data_rows = 0
    for row in rows[header_idx + 1 :]:
        if _row_has_data(row):
            data_rows += 1

    if data_rows == 0 and holdings_hits == 0:
        return base_penalty + 0.05, header_idx, "empty"

    if holdings_hits >= 2 and tx_hits <= 1:
        score = 0.55 + min(0.35, holdings_hits * 0.08) + min(0.1, data_rows / 500)
        return base_penalty + score, header_idx, "holdings"

    if tx_hits >= 2 and date_hit and amount_hit:
        score = 0.65 + min(0.25, tx_hits * 0.05) + min(0.1, data_rows / 1000)
        return base_penalty + min(0.99, score), header_idx, "transactions"

    if tx_hits >= 1 or date_hit:
        score = 0.35 + tx_hits * 0.08 + date_hit * 0.1 + amount_hit * 0.1
        return base_penalty + min(0.75, score), header_idx, "unknown"

    return base_penalty + 0.1, header_idx, "unknown"


def _enforce_limits(*, total_cells: int, sheet_count: int, rows_in_sheet: int) -> None:
    if sheet_count > MAX_SHEETS:
        raise TabularExtractError(f"Workbook exceeds maximum of {MAX_SHEETS} sheets", code="too_many_sheets")
    if rows_in_sheet > MAX_ROWS_PER_SHEET:
        raise TabularExtractError(
            f"Sheet exceeds maximum of {MAX_ROWS_PER_SHEET} rows",
            code="too_many_rows",
        )
    if total_cells > MAX_CELLS_TOTAL:
        raise TabularExtractError(
            f"Document exceeds maximum of {MAX_CELLS_TOTAL} cells",
            code="too_many_cells",
        )


def _extension_for_filename(filename: str) -> str:
    ext = PurePath(filename or "upload.csv").suffix.lower()
    if not ext:
        return ".csv"
    return ext


def _format_from_extension(ext: str) -> TabularFormat:
    if ext == ".tsv":
        return "tsv"
    if ext == ".txt":
        return "txt"
    if ext == ".xlsx":
        return "xlsx"
    if ext == ".xls":
        return "xls"
    if ext == ".pdf":
        return "pdf"
    return "csv"


_OLE2_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_PDF_LINE_DATE_RE = re.compile(
    r"^\s*(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4})\b(.*)$"
)
_PDF_AMOUNT_TOKEN_RE = re.compile(
    r"(?:₹|INR|Rs\.?\s*)?(\(?[+-]?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?\)?|[+-]?\d+\.\d{1,2})(?:\s*(Cr|Dr|CR|DR))?"
)


def _is_encrypted_office_bytes(content: bytes) -> bool:
    if content.startswith(_OLE2_MAGIC):
        if (
            b"EncryptedPackage" in content
            or b"E\x00n\x00c\x00r\x00y\x00p\x00t\x00e\x00d\x00P\x00a\x00c\x00k\x00a\x00g\x00e" in content
            or b"EncryptionInfo" in content
        ):
            return True
    if content.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                return any((info.flag_bits & 0x1) != 0 for info in zf.infolist())
        except Exception:
            return False
    return False


def _decode_text_bytes(content: bytes) -> str:
    if content.startswith((_OLE2_MAGIC, b"PK\x03\x04", b"%PDF-", b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")):
        raise TabularExtractError(
            "Binary file content does not match text/CSV extension",
            code="corrupted_file",
        )
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = content.decode("utf-16", errors="replace")
    else:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = content.decode("cp1252", errors="replace")
    if "\x00" in text:
        raise TabularExtractError("Corrupted or binary file cannot be parsed as text", code="corrupted_file")
    return text.strip()


class _HTMLTableExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.tables: list[list[list[str]]] = []
        self._in_table = False
        self._in_row = False
        self._in_cell = False
        self._cur_table: list[list[str]] = []
        self._cur_row: list[str] = []
        self._cur_cell: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        del attrs
        t = tag.lower()
        if t == "table":
            if not self._in_table:
                self._in_table = True
                self._cur_table = []
        elif t == "tr" and self._in_table:
            self._in_row = True
            self._cur_row = []
        elif t in ("td", "th") and self._in_row:
            self._in_cell = True
            self._cur_cell = []
        elif t == "br" and self._in_cell:
            self._cur_cell.append(" ")

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._cur_cell.append(data)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("td", "th") and self._in_cell:
            self._in_cell = False
            cell = re.sub(r"\s+", " ", "".join(self._cur_cell)).strip()
            self._cur_row.append(cell)
        elif t == "tr" and self._in_row:
            self._in_row = False
            if any(c.strip() for c in self._cur_row):
                self._cur_table.append(self._cur_row)
        elif t == "table" and self._in_table:
            self._in_table = False
            if self._cur_table:
                self.tables.append(self._cur_table)


def extract_tabular_document(*, filename: str, content: bytes) -> TabularDocument:
    if len(content) > MAX_UPLOAD_BYTES:
        raise TabularExtractError(
            f"File exceeds maximum upload size of {MAX_UPLOAD_BYTES} bytes",
            code="file_too_large",
        )

    ext = _extension_for_filename(filename)
    if ext not in ALLOWED_EXTENSIONS:
        raise TabularExtractError(
            f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
            code="unsupported_extension",
        )

    if not content or not content.strip():
        raise TabularExtractError("File is empty", code="empty_file")

    fmt = _format_from_extension(ext)

    if fmt == "xlsx":
        return _extract_xlsx(filename=filename, content=content, fmt=fmt)

    if fmt == "xls":
        return _extract_xls(filename=filename, content=content, fmt=fmt)

    if fmt == "pdf":
        return _extract_pdf(filename=filename, content=content, fmt=fmt)

    text = _decode_text_bytes(content)
    if not text:
        raise TabularExtractError("File is empty", code="empty_file")

    delimiter = "\t" if fmt == "tsv" else None
    rows = _parse_delimited_text(text, delimiter=delimiter)
    if not rows:
        raise TabularExtractError("File is empty", code="empty_file")

    score, header_idx, kind = _score_sheet("Sheet1", rows)
    cell_count = sum(len(r) for r in rows)
    _enforce_limits(total_cells=cell_count, sheet_count=1, rows_in_sheet=len(rows))

    sheet = TabularSheet(
        name="Sheet1",
        rows=rows,
        detected_header_index=header_idx,
        candidate_score=score,
        sheet_kind=kind,
    )
    meta_rows = rows[: min(15, len(rows))]
    return TabularDocument(
        filename=filename or "upload.csv",
        format=fmt,
        sheets=[sheet],
        metadata={
            "intro_rows": meta_rows,
            "delimiter": delimiter or _detect_delimiter(text[:4000]),
            "extraction_method": "delimited_text",
        },
    )


def _parse_pdf_statement_text_lines(page_texts: list[str]) -> list[list[str]]:
    """Fallback parser for borderless text-based bank PDF statements."""
    parsed_txs: list[list[str]] = []
    for page_text in page_texts:
        for raw_line in (page_text or "").splitlines():
            line = re.sub(r"\s+", " ", raw_line).strip()
            if not line or re.match(r"^(page\s+\d+|statement\s+of|generated\s+on)", line, re.I):
                continue
            m = _PDF_LINE_DATE_RE.match(line)
            if not m:
                # Continuation of multi-line narration
                if (
                    parsed_txs
                    and len(line) <= 90
                    and not _PDF_AMOUNT_TOKEN_RE.fullmatch(line)
                    and not any(k in line.lower() for k in ("opening balance", "closing balance", "total", "header"))
                ):
                    prev_desc = parsed_txs[-1][1]
                    if len(prev_desc) < 180:
                        parsed_txs[-1][1] = f"{prev_desc} {line}".strip()
                continue

            dt_token = m.group(1).strip()
            rest = m.group(2).strip()
            amt_matches = list(_PDF_AMOUNT_TOKEN_RE.finditer(rest))
            if not amt_matches:
                continue

            # Pick transaction amount (and optional running balance if >=2 trailing numeric columns)
            if len(amt_matches) >= 2 and amt_matches[-1].start() > amt_matches[-2].end() - 1:
                tx_match = amt_matches[-2]
                bal_token = amt_matches[-1].group(1)
                narration_part = rest[: tx_match.start()].strip()
            else:
                tx_match = amt_matches[-1]
                bal_token = ""
                narration_part = rest[: tx_match.start()].strip()

            amt_token = tx_match.group(1)
            dir_token = (tx_match.group(2) or "").strip()
            if not dir_token:
                tail_after_amt = rest[tx_match.end() :].strip()
                m_dir = re.match(r"^(Cr|Dr|CR|DR|Credit|Debit)\b", tail_after_amt, re.I)
                if m_dir:
                    dir_token = m_dir.group(1)

            # Strip optional secondary value-date at start of narration
            narration_part = re.sub(
                r"^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4})\s+",
                "",
                narration_part,
            ).strip(" -|:\t")
            parsed_txs.append([dt_token, narration_part or "Statement Entry", amt_token, dir_token, bal_token])

    if not parsed_txs:
        return []
    return [["Date", "Description", "Amount", "Direction", "Balance"], *parsed_txs]


def _extract_scanned_pdf_rows(*, content: bytes) -> tuple[list[list[str]], str]:
    """Attempt OCR / Vision structured extraction for scanned PDFs; never fabricate rows."""
    # 1. Local pytesseract OCR if installed on host
    try:
        import pdfplumber
        import pytesseract

        ocr_texts: list[str] = []
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            for page in pdf.pages[:25]:
                pil_img = page.to_image(resolution=200).original
                ocr_texts.append(pytesseract.image_to_string(pil_img) or "")
        ocr_rows = _parse_pdf_statement_text_lines(ocr_texts)
        if len(ocr_rows) >= 2:
            return ocr_rows, "pdf_ocr_tesseract"
    except Exception:
        pass

    # 2. Multimodal Gemini PDF OCR extraction with strict validation when GEMINI_API_KEY is configured
    from app.core.config import settings

    gemini_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if gemini_key:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=gemini_key)
            prompt = (
                "Extract the financial statement transaction table from this scanned PDF. "
                "Do NOT invent or guess values. If no readable transactions exist, return {\"rows\": []}. "
                "Return ONLY JSON: "
                "{\"headers\": [\"Date\", \"Description\", \"Amount\", \"Direction\", \"Balance\"], "
                "\"rows\": [[\"DD/MM/YYYY\", \"narration\", \"1234.50\", \"Dr or Cr or empty\", \"balance or empty\"]]}."
            )
            resp = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=[
                    types.Part.from_bytes(data=content, mime_type="application/pdf"),
                    prompt,
                ],
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    response_mime_type="application/json",
                ),
            )
            payload = json.loads(resp.text or "{}")
            headers = [str(h).strip() for h in (payload.get("headers") or ["Date", "Description", "Amount", "Direction", "Balance"])]
            valid_rows: list[list[str]] = []
            for r in payload.get("rows") or []:
                if not isinstance(r, list) or len(r) < 3:
                    continue
                cells = [_cell_str(c) for c in r]
                # Require date-like first cell and numeric-like amount cell so nothing is fabricated
                if not cells[0] or not re.search(r"\d", cells[0]):
                    continue
                if not any(_looks_like_value(c) and not _DATEISH.match(c) for c in cells[1:]):
                    continue
                valid_rows.append(cells)
            if valid_rows:
                return [headers, *valid_rows], "pdf_ocr_gemini"
        except Exception:
            pass

    return [], "none"


def _extract_pdf(*, filename: str, content: bytes, fmt: TabularFormat) -> TabularDocument:
    if not content.startswith(b"%PDF-"):
        raise TabularExtractError("Malformed or unreadable PDF", code="malformed_pdf")
    try:
        import pdfplumber
    except ImportError as exc:
        raise TabularExtractError("PDF support is not available on this server", code="pdf_unavailable") from exc

    rows: list[list[str]] = []
    text_table_rows: list[list[str]] = []
    page_texts: list[str] = []
    total_chars = 0
    total_images = 0

    try:
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            for page in pdf.pages:
                total_chars += len(page.chars or [])
                total_images += len(page.images or [])
                page_texts.append(page.extract_text(layout=True) or page.extract_text() or "")
                for table in page.extract_tables() or []:
                    for raw_row in table:
                        if not raw_row:
                            continue
                        str_row = [_cell_str(c) for c in raw_row]
                        if any(str(c).strip() for c in str_row):
                            rows.append(str_row)
            multi_col_ruled = sum(1 for r in rows if sum(1 for c in r if c.strip()) >= 2)
            if multi_col_ruled < 2 and total_chars >= 20:
                for page in pdf.pages:
                    t_tables = (
                        page.extract_tables(
                            table_settings={"vertical_strategy": "text", "horizontal_strategy": "text"}
                        )
                        or []
                    )
                    for table in t_tables:
                        for raw_row in table:
                            if not raw_row:
                                continue
                            str_row = [_cell_str(c) for c in raw_row]
                            if sum(1 for c in str_row if c.strip()) >= 2:
                                text_table_rows.append(str_row)
    except Exception as exc:
        exc_name = exc.__class__.__name__.lower()
        exc_msg = str(exc).lower()
        if "password" in exc_name or "encrypt" in exc_name or "password" in exc_msg:
            raise TabularExtractError(
                "PDF is password-protected. Please unlock the PDF before uploading.",
                code="password_protected",
            ) from exc
        raise TabularExtractError("Malformed or unreadable PDF", code="malformed_pdf") from exc

    extraction_method = "pdf_table"
    multi_col_ruled = sum(1 for r in rows if sum(1 for c in r if c.strip()) >= 2)
    if multi_col_ruled < 2:
        # Prefer statement text-line parser if it finds structured date+amount rows; else text-strategy tables
        line_rows = _parse_pdf_statement_text_lines(page_texts) if total_chars >= 20 else []
        if len(line_rows) >= 2:
            rows = line_rows
            extraction_method = "pdf_text_layout"
        elif len(text_table_rows) >= 2:
            rows = text_table_rows
            extraction_method = "pdf_text_table"
        elif total_chars < 25 or total_images > 0:
            ocr_rows, ocr_method = _extract_scanned_pdf_rows(content=content)
            if len(ocr_rows) >= 2:
                rows = ocr_rows
                extraction_method = ocr_method
            else:
                raise TabularExtractError(
                    "Scanned or image-based PDF detected without selectable text. Enable OCR/vision or upload a text PDF, CSV, or XLSX statement.",
                    code="scanned_pdf_ocr_required",
                )

    if not rows:
        raise TabularExtractError(
            "No transaction tables detected in PDF — export statement as CSV/XLSX if possible",
            code="no_data_sheet",
        )

    score, header_idx, kind = _score_sheet("PDF", rows)
    cell_count = sum(len(r) for r in rows)
    _enforce_limits(total_cells=cell_count, sheet_count=1, rows_in_sheet=len(rows))

    sheet = TabularSheet(
        name="PDF",
        rows=rows,
        detected_header_index=header_idx,
        candidate_score=score,
        sheet_kind=kind,
    )
    return TabularDocument(
        filename=filename or "upload.pdf",
        format=fmt,
        sheets=[sheet],
        metadata={
            "intro_rows": rows[: min(15, len(rows))],
            "converted_from": "pdf",
            "extraction_method": extraction_method,
            "is_scanned_pdf": extraction_method.startswith("pdf_ocr"),
        },
    )


def _extract_xls(*, filename: str, content: bytes, fmt: TabularFormat) -> TabularDocument:
    """Extract legacy .xls exports (HTML table, SpreadsheetML XML, delimited text, or BIFF via xlrd)."""
    if _is_encrypted_office_bytes(content):
        raise TabularExtractError(
            "Workbook is password-protected. Please remove the password and upload again.",
            code="password_protected",
        )

    # 1. Misnamed .xlsx ZIP archive
    if content.startswith(b"PK\x03\x04"):
        doc = _extract_xlsx(filename=filename, content=content, fmt="xls")
        doc.metadata["converted_from"] = "xls"
        return doc

    # 2. Binary OLE2 / BIFF8 .xls
    if content.startswith(_OLE2_MAGIC):
        try:
            import xlrd
        except ImportError as exc:
            raise TabularExtractError(
                "Legacy binary .xls workbook detected. Please re-save as .xlsx or .csv and upload again.",
                code="unsupported_xls_binary",
            ) from exc

        try:
            wb = xlrd.open_workbook(file_contents=content)
        except Exception as exc:
            if "encrypted" in str(exc).lower() or "password" in str(exc).lower():
                raise TabularExtractError(
                    "Workbook is password-protected. Please remove the password and upload again.",
                    code="password_protected",
                ) from exc
            raise TabularExtractError("Malformed or unreadable XLS workbook", code="malformed_xls") from exc

        if wb.nsheets > MAX_SHEETS:
            raise TabularExtractError(f"Workbook exceeds maximum of {MAX_SHEETS} sheets", code="too_many_sheets")

        total_cells = 0
        tabular_sheets: list[TabularSheet] = []
        for idx in range(wb.nsheets):
            ws = wb.sheet_by_index(idx)
            if ws.nrows > MAX_ROWS_PER_SHEET:
                raise TabularExtractError(
                    f"Sheet '{ws.name}' exceeds maximum of {MAX_ROWS_PER_SHEET} rows",
                    code="too_many_rows",
                )
            rows: list[list[str]] = []
            for r_idx in range(ws.nrows):
                str_row: list[str] = []
                for c_idx in range(ws.ncols):
                    cell = ws.cell(r_idx, c_idx)
                    if cell.ctype == xlrd.XL_CELL_DATE:
                        dt_val = xlrd.xldate_as_datetime(cell.value, wb.datemode)
                        str_row.append(dt_val.strftime("%Y-%m-%d"))
                    else:
                        str_row.append(_cell_str(cell.value))
                rows.append(str_row)
                total_cells += len(str_row) or 1
                if total_cells > MAX_CELLS_TOTAL:
                    raise TabularExtractError(
                        f"Document exceeds maximum of {MAX_CELLS_TOTAL} cells",
                        code="too_many_cells",
                    )
            score, header_idx, kind = _score_sheet(ws.name, rows)
            tabular_sheets.append(
                TabularSheet(
                    name=ws.name or f"Sheet{idx + 1}",
                    rows=rows,
                    detected_header_index=header_idx,
                    candidate_score=score,
                    sheet_kind=kind,
                )
            )
        if not tabular_sheets:
            raise TabularExtractError("Workbook contains no sheets", code="empty_file")
        primary = max(tabular_sheets, key=lambda s: s.candidate_score)
        return TabularDocument(
            filename=filename or "upload.xls",
            format=fmt,
            sheets=tabular_sheets,
            metadata={
                "intro_rows": primary.rows[: min(15, len(primary.rows))],
                "sheet_count": len(tabular_sheets),
                "primary_sheet": primary.name,
                "converted_from": "xls",
                "extraction_method": "xlrd_biff",
            },
        )

    # 3. Text-backed .xls exports (HTML table, XML SpreadsheetML, or TSV/CSV from bank portals)
    text = _decode_text_bytes(content)
    if not text:
        raise TabularExtractError("File is empty", code="empty_file")
    head_lower = text[:4096].lower()

    if (
        "<table" in head_lower
        and ("<tr" in head_lower or "<td" in head_lower or "<th" in head_lower)
        and "<workbook" not in head_lower
        and "urn:schemas-microsoft-com:office:spreadsheet" not in head_lower
    ):
        parser = _HTMLTableExtractor()
        parser.feed(text)
        if not parser.tables:
            raise TabularExtractError("No data tables found in HTML-formatted .xls file", code="no_data_sheet")
        total_cells = 0
        sheets: list[TabularSheet] = []
        for idx, tbl in enumerate(parser.tables[:MAX_SHEETS]):
            total_cells += sum(len(r) for r in tbl)
            _enforce_limits(total_cells=total_cells, sheet_count=len(parser.tables), rows_in_sheet=len(tbl))
            name = f"Table{idx + 1}"
            score, header_idx, kind = _score_sheet(name, tbl)
            sheets.append(
                TabularSheet(
                    name=name,
                    rows=tbl,
                    detected_header_index=header_idx,
                    candidate_score=score,
                    sheet_kind=kind,
                )
            )
        primary = max(sheets, key=lambda s: s.candidate_score)
        return TabularDocument(
            filename=filename or "upload.xls",
            format=fmt,
            sheets=sheets,
            metadata={
                "intro_rows": primary.rows[: min(15, len(primary.rows))],
                "converted_from": "xls",
                "extraction_method": "xls_html_table",
            },
        )

    if "<workbook" in head_lower or "urn:schemas-microsoft-com:office:spreadsheet" in head_lower:
        try:
            root = ET.fromstring(text)
        except ET.ParseError as exc:
            raise TabularExtractError("Malformed XML SpreadsheetML .xls file", code="malformed_xls") from exc

        def _local(tag: str) -> str:
            return tag.rsplit("}", 1)[-1] if "}" in tag else tag

        sheets = []
        total_cells = 0
        for ws_idx, ws_el in enumerate(el for el in root.iter() if _local(el.tag) == "Worksheet"):
            ws_name = next((v for k, v in ws_el.attrib.items() if _local(k) == "Name"), f"Sheet{ws_idx + 1}")
            rows = []
            for row_el in (el for el in ws_el.iter() if _local(el.tag) == "Row"):
                row_vals: list[str] = []
                col_pos = 0
                for cell_el in row_el:
                    if _local(cell_el.tag) != "Cell":
                        continue
                    idx_attr = next((v for k, v in cell_el.attrib.items() if _local(k) == "Index"), None)
                    if idx_attr and idx_attr.isdigit():
                        target_idx = max(0, int(idx_attr) - 1)
                        while col_pos < target_idx:
                            row_vals.append("")
                            col_pos += 1
                    data_text = "".join(cell_el.itertext()).strip()
                    row_vals.append(data_text)
                    col_pos += 1
                rows.append(row_vals)
                total_cells += len(row_vals) or 1
                _enforce_limits(total_cells=total_cells, sheet_count=ws_idx + 1, rows_in_sheet=len(rows))
            score, header_idx, kind = _score_sheet(ws_name, rows)
            sheets.append(
                TabularSheet(
                    name=ws_name,
                    rows=rows,
                    detected_header_index=header_idx,
                    candidate_score=score,
                    sheet_kind=kind,
                )
            )
        if not sheets:
            raise TabularExtractError("No worksheets found in XML .xls file", code="empty_file")
        primary = max(sheets, key=lambda s: s.candidate_score)
        return TabularDocument(
            filename=filename or "upload.xls",
            format=fmt,
            sheets=sheets,
            metadata={
                "intro_rows": primary.rows[: min(15, len(primary.rows))],
                "converted_from": "xls",
                "extraction_method": "xls_xml",
            },
        )

    rows = _parse_delimited_text(text)
    if not rows:
        raise TabularExtractError("File is empty", code="empty_file")
    score, header_idx, kind = _score_sheet("Sheet1", rows)
    _enforce_limits(total_cells=sum(len(r) for r in rows), sheet_count=1, rows_in_sheet=len(rows))
    sheet = TabularSheet(
        name="Sheet1",
        rows=rows,
        detected_header_index=header_idx,
        candidate_score=score,
        sheet_kind=kind,
    )
    return TabularDocument(
        filename=filename or "upload.xls",
        format=fmt,
        sheets=[sheet],
        metadata={
            "intro_rows": rows[: min(15, len(rows))],
            "converted_from": "xls",
            "extraction_method": "xls_delimited",
        },
    )


def _extract_xlsx(*, filename: str, content: bytes, fmt: TabularFormat) -> TabularDocument:
    if _is_encrypted_office_bytes(content):
        raise TabularExtractError(
            "Workbook is password-protected. Please remove the password and upload again.",
            code="password_protected",
        )
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise TabularExtractError("XLSX support is not available on this server", code="xlsx_unavailable") from exc

    try:
        wb = load_workbook(filename=io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise TabularExtractError("Malformed or unreadable XLSX workbook", code="malformed_xlsx") from exc

    sheet_names = wb.sheetnames[:MAX_SHEETS]
    if len(wb.sheetnames) > MAX_SHEETS:
        wb.close()
        raise TabularExtractError(f"Workbook exceeds maximum of {MAX_SHEETS} sheets", code="too_many_sheets")

    total_cells = 0
    tabular_sheets: list[TabularSheet] = []

    try:
        for name in sheet_names:
            ws = wb[name]
            rows: list[list[str]] = []
            row_count = 0
            for row in ws.iter_rows(values_only=True):
                row_count += 1
                if row_count > MAX_ROWS_PER_SHEET:
                    raise TabularExtractError(
                        f"Sheet '{name}' exceeds maximum of {MAX_ROWS_PER_SHEET} rows",
                        code="too_many_rows",
                    )
                str_row = [_cell_str(c) for c in row]
                rows.append(str_row)
                total_cells += len(str_row) or 1
                if total_cells > MAX_CELLS_TOTAL:
                    raise TabularExtractError(
                        f"Document exceeds maximum of {MAX_CELLS_TOTAL} cells",
                        code="too_many_cells",
                    )

            score, header_idx, kind = _score_sheet(name, rows)
            tabular_sheets.append(
                TabularSheet(
                    name=name,
                    rows=rows,
                    detected_header_index=header_idx,
                    candidate_score=score,
                    sheet_kind=kind,
                )
            )
    finally:
        wb.close()

    if not tabular_sheets:
        raise TabularExtractError("Workbook contains no sheets", code="empty_file")

    primary = max(tabular_sheets, key=lambda s: s.candidate_score)
    intro = primary.rows[: min(15, len(primary.rows))]

    return TabularDocument(
        filename=filename or "upload.xlsx",
        format=fmt,
        sheets=tabular_sheets,
        metadata={
            "intro_rows": intro,
            "sheet_count": len(tabular_sheets),
            "primary_sheet": primary.name,
            "converted_from": "xlsx",
        },
    )


def select_primary_sheet(document: TabularDocument) -> TabularSheet:
    sheet = document.primary_sheet()
    if sheet is None:
        raise TabularExtractError("No sheets in document", code="empty_file")
    if sheet.sheet_kind == "empty" and sheet.candidate_score < 0.2:
        raise TabularExtractError("No transaction or holdings data detected in file", code="no_data_sheet")
    return sheet


def select_primary_sheet_for_intent(document: TabularDocument, intent: str | None) -> TabularSheet:
    """Prefer sheet kind aligned with UI intent (investments vs transactions)."""
    intent_norm = (intent or "").strip().lower()
    if intent_norm in ("investments", "holdings", "assets"):
        candidates = [s for s in document.sheets if s.sheet_kind == "holdings"]
        if candidates:
            return max(candidates, key=lambda s: s.candidate_score)
    if intent_norm in ("transactions", "bank"):
        candidates = [s for s in document.sheets if s.sheet_kind == "transactions"]
        if candidates:
            return max(candidates, key=lambda s: s.candidate_score)
    return select_primary_sheet(document)


def institution_hints_from_metadata(document: TabularDocument) -> list[str]:
    """Non-authoritative hints from intro/metadata rows (for downstream detectors)."""
    hints: list[str] = []
    intro = document.metadata.get("intro_rows") or []
    for row in intro:
        line = " ".join(str(c) for c in row if str(c).strip())
        if not line:
            continue
        if re.search(r"\b(hdfc|icici|sbi|axis|kotak|zerodha|groww|hsbc|yes bank)\b", line, re.I):
            hints.append(line[:200])
    return hints[:5]
