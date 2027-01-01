"""Generic deterministic header + sample-data profiling → semantic classification."""

from __future__ import annotations

from dataclasses import dataclass
import re

from app.services.ingestion.column_semantics import ColumnMappingEntry, ColumnSemantic, MappingSource

_ISO_CURRENCIES = frozenset({"inr", "usd", "eur", "gbp", "aed", "sgd", "cad", "aud", "jpy", "chf"})
_DIRECTION_VALUES = frozenset(
    {
        "exp",
        "exp.",
        "expense",
        "inc",
        "income",
        "dr",
        "cr",
        "debit",
        "credit",
        "transfer",
        "transfer-in",
        "transfer-out",
        "transfer in",
        "transfer out",
        "in",
        "out",
        "inflow",
        "outflow",
        "withdrawal",
        "deposit",
        "expense balance",
        "income balance",
    }
)
_DATE_CELL_RE = re.compile(
    r"^(\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]*\d{2,4})"
)
_NUMERIC_CELL_RE = re.compile(r"^\(?[+-]?(?:₹|INR|Rs\.?\s*)?\d[\d,]*(?:\.\d+)?\)?$", re.I)


@dataclass(frozen=True)
class ColumnDataProfile:
    non_empty: int = 0
    numeric_ratio: float = 0.0
    date_ratio: float = 0.0
    direction_ratio: float = 0.0
    currency_ratio: float = 0.0
    avg_digit_len: float = 0.0


def profile_columns(headers: list[str], sample_rows: list[list[str]] | None) -> list[ColumnDataProfile]:
    col_count = len(headers)
    if not sample_rows or col_count == 0:
        return [ColumnDataProfile() for _ in range(col_count)]

    profiles: list[ColumnDataProfile] = []
    scan_rows = sample_rows[:25]
    for col_idx in range(col_count):
        non_empty = 0
        num_hits = 0
        date_hits = 0
        dir_hits = 0
        ccy_hits = 0
        digit_lens: list[int] = []

        for row in scan_rows:
            raw = str(row[col_idx]).strip() if col_idx < len(row) and row[col_idx] is not None else ""
            if not raw:
                continue
            non_empty += 1
            lower = raw.lower()
            if lower in _ISO_CURRENCIES:
                ccy_hits += 1
            if lower in _DIRECTION_VALUES:
                dir_hits += 1
            if _DATE_CELL_RE.match(raw):
                date_hits += 1
            elif _NUMERIC_CELL_RE.match(raw):
                num_hits += 1
                digits_only = re.sub(r"\D", "", raw)
                digit_lens.append(len(digits_only))

        if non_empty == 0:
            profiles.append(ColumnDataProfile())
            continue
        profiles.append(
            ColumnDataProfile(
                non_empty=non_empty,
                numeric_ratio=num_hits / non_empty,
                date_ratio=date_hits / non_empty,
                direction_ratio=dir_hits / non_empty,
                currency_ratio=ccy_hits / non_empty,
                avg_digit_len=(sum(digit_lens) / len(digit_lens)) if digit_lens else 0.0,
            )
        )
    return profiles

# Order matters for tie-breaking when scores equal
SEMANTIC_PATTERNS: dict[ColumnSemantic, tuple[str, ...]] = {
    ColumnSemantic.DATE: ("transaction date", "value date", "txn date", "posting date", "period", "date", "time", "dt", "when"),
    ColumnSemantic.MERCHANT: ("merchant", "payee", "vendor"),
    ColumnSemantic.DESCRIPTION: (
        "narration",
        "description",
        "particulars",
        "remarks",
        "detail",
        "summary",
        "title",
        "note",
        "instrument",
        "holding",
        "security",
        "company name",
        "name",
        "asset name",
    ),
    ColumnSemantic.DEBIT: ("debit amount", "debit", "withdrawal", "outflow", "spent", "paid out", "dr"),
    ColumnSemantic.CREDIT: ("credit amount", "credit", "deposit", "inflow", "received", "paid in", "cr"),
    ColumnSemantic.AMOUNT: ("transaction amount", "amount (inr)", "amount", "amt", "inr", "sum", "total amount"),
    ColumnSemantic.DIRECTION: ("income/expense", "direction", "dr/cr", "cr/dr", "d/c", "type", "flow"),
    ColumnSemantic.BALANCE: ("closing balance", "balance", "running balance"),
    ColumnSemantic.REFERENCE: ("reference", "utr", "ref no", "ref.", "cheque", "chq"),
    ColumnSemantic.ACCOUNT: (
        "account name",
        "account number",
        "accounts",
        "account",
        "source",
        "bank",
        "card",
        "wallet",
        "mode",
    ),
    ColumnSemantic.CURRENCY: ("currency", "ccy", "curr"),
    ColumnSemantic.CATEGORY: ("category", "main category", "asset class", "asset_class", "class"),
    ColumnSemantic.SUBCATEGORY: ("subcategory", "sub-category", "subcat", "sub category"),
    ColumnSemantic.SYMBOL: ("tradingsymbol", "trading symbol", "symbol", "scrip", "ticker"),
    ColumnSemantic.ISIN: ("isin",),
    ColumnSemantic.QUANTITY: ("quantity", "qty", "units", "qty."),
    ColumnSemantic.AVERAGE_COST: (
        "avg cost",
        "average cost",
        "avg. cost",
        "cost price",
        "buy avg",
        "invested",
        "invested value",
        "invested_value",
    ),
    ColumnSemantic.PRICE: ("ltp", "last price", "current price", "price", "nav", "rate", "unit price"),
    ColumnSemantic.VALUE: ("cur. val", "cur val", "current value", "value", "market value", "mkt val"),
    ColumnSemantic.IGNORE: ("serial", "sr no", "s.no", "s no", "#"),
}


def _norm(h: str) -> str:
    cleaned = (h or "").strip().lower().replace("_", " ").replace("-", " ")
    cleaned = re.sub(r"\s*/\s*", "/", cleaned)
    return re.sub(r"\s+", " ", cleaned)


def _score_header(header: str, semantic: ColumnSemantic) -> float:
    h = _norm(header)
    if not h:
        return 0.0
    if semantic == ColumnSemantic.AMOUNT and h in _ISO_CURRENCIES:
        # Currency-named amount column (e.g. "INR") scores below explicit "Amount"
        return 0.88
    patterns = SEMANTIC_PATTERNS.get(semantic, ())
    best = 0.0
    for p in patterns:
        if h == p:
            best = max(best, 1.0)
        elif p in h:
            best = max(best, 0.85)
        elif h in p and len(h) >= 3:
            best = max(best, 0.7)
    if semantic == ColumnSemantic.CATEGORY and "sub" in h:
        return 0.0
    if semantic == ColumnSemantic.AMOUNT and "balance" in h:
        return 0.0
    return best


def map_columns_deterministic(
    headers: list[str],
    sample_rows: list[list[str]] | None = None,
) -> list[ColumnMappingEntry]:
    """Assign one semantic per column using header patterns + sample data profiling."""
    profiles = profile_columns(headers, sample_rows)
    entries: list[ColumnMappingEntry] = []
    for idx, raw in enumerate(headers):
        header = str(raw).strip()
        h_norm = _norm(header)
        prof = profiles[idx] if idx < len(profiles) else ColumnDataProfile()

        scores: list[tuple[float, ColumnSemantic]] = []
        for semantic in SEMANTIC_PATTERNS:
            sc = _score_header(header, semantic)
            if sc > 0:
                scores.append((sc, semantic))
        scores.sort(key=lambda x: (-x[0], x[1].value))
        if not scores:
            entries.append(
                ColumnMappingEntry(
                    index=idx,
                    header=header,
                    semantic=ColumnSemantic.UNKNOWN,
                    source="deterministic",
                    confidence="REVIEW_REQUIRED",
                    requires_review=True,
                    evidence=["no_alias_match"],
                )
            )
            continue

        score, semantic = scores[0]
        evidence = [f"alias_score:{score:.2f}"]

        # Data-profiling refinements when sample rows are available
        if prof.non_empty > 0:
            # 1. Numeric "Accounts" column must never become an account name
            if (
                semantic == ColumnSemantic.ACCOUNT
                and prof.numeric_ratio >= 0.75
                and "number" not in h_norm
                and "no" not in h_norm.split()
            ):
                entries.append(
                    ColumnMappingEntry(
                        index=idx,
                        header=header,
                        semantic=ColumnSemantic.IGNORE,
                        source="deterministic",
                        confidence="LOW",
                        requires_review=False,
                        evidence=[*evidence, "data_profile:numeric_account_ignored"],
                    )
                )
                continue

            # 2. Currency-code header ("INR", "USD") containing ISO codes vs numeric amounts
            if h_norm in _ISO_CURRENCIES:
                if prof.currency_ratio >= 0.75:
                    semantic = ColumnSemantic.CURRENCY
                    score = 0.98
                    evidence.append("data_profile:iso_currency_values")
                elif prof.numeric_ratio >= 0.75:
                    semantic = ColumnSemantic.AMOUNT
                    score = 0.88
                    evidence.append("data_profile:currency_header_numeric_amount")

            # 3. Amount column that actually holds non-numeric text
            if semantic in (ColumnSemantic.AMOUNT, ColumnSemantic.DEBIT, ColumnSemantic.CREDIT) and prof.numeric_ratio < 0.25:
                if prof.currency_ratio >= 0.75:
                    semantic = ColumnSemantic.CURRENCY
                    score = 0.90
                    evidence.append("data_profile:reclassified_to_currency")
                elif prof.direction_ratio >= 0.75:
                    semantic = ColumnSemantic.DIRECTION
                    score = 0.90
                    evidence.append("data_profile:reclassified_to_direction")

        if score >= 0.95:
            band = "HIGH"
            review = False
        elif score >= 0.75:
            band = "MEDIUM"
            review = False
        else:
            band = "LOW"
            review = True
        entries.append(
            ColumnMappingEntry(
                index=idx,
                header=header,
                semantic=semantic,
                source="deterministic",
                confidence=band,
                requires_review=review,
                evidence=evidence,
            )
        )
    return entries


def merge_institution_over_deterministic(
    institution_cols: list[ColumnMappingEntry],
    deterministic_cols: list[ColumnMappingEntry],
) -> list[ColumnMappingEntry]:
    """Institution adapter wins on overlapping indices/semantics."""
    by_index = {c.index: c for c in deterministic_cols}
    for col in institution_cols:
        by_index[col.index] = col
    # Ensure institution-only semantics also occupy their slots
    used_semantics = {c.semantic for c in institution_cols}
    merged = list(by_index.values())
    for col in deterministic_cols:
        if col.semantic in used_semantics and col.index not in {c.index for c in institution_cols}:
            # demote duplicate semantic on other columns
            if col.semantic in used_semantics:
                alt = col.model_copy(
                    update={
                        "semantic": ColumnSemantic.UNKNOWN,
                        "confidence": "REVIEW_REQUIRED",
                        "requires_review": True,
                        "source": "deterministic",
                        "evidence": col.evidence + ["superseded_by_institution_adapter"],
                    }
                )
                by_index[col.index] = alt
    return sorted(by_index.values(), key=lambda c: c.index)
