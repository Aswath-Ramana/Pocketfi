"""Policy & numeric grounding verification for Arthur AI responses."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

SEBI_RESTRICTED_REGEX = re.compile(
    r"(\b\d{1,2}%\s*(?:in|to|towards)?\s*(?:equity|debt|elss|stocks|mutual funds|nps|ppf)\b|"
    r"\b(?:buy|sell|switch into|invest in)\s+[A-Z][A-Za-z0-9\s]+(?:fund|etf|growth|direct)\b)",
    re.IGNORECASE,
)

SEBI_REFUSAL = (
    "I can help analyze your financial ratios and historic spending patterns, "
    "but I cannot prescribe specific portfolio allocation percentages or recommend individual investment products. "
    "To model custom allocations, please adjust your scenario variables in the FIRE simulator or consult a SEBI-registered RIA."
)

# Matches currency amounts, percentages, lakh/crore expressions, and standalone formatted numbers.
_NUMBER_TOKEN_RE = re.compile(
    r"(?P<currency>₹|Rs\.?|INR|\$)?\s*"
    r"(?P<sign>-)?"
    r"(?P<num>\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"\s*(?P<suffix>%|percent|pct|crores?|cr\b|lakhs?|lac\b|l\b|k\b|months?|yrs?|years?)?",
    re.IGNORECASE,
)

_BENCHMARK_NUMBERS = {
    Decimal("0"),
    Decimal("1"),
    Decimal("2"),
    Decimal("3"),
    Decimal("4"),
    Decimal("5"),
    Decimal("6"),
    Decimal("10"),
    Decimal("12"),
    Decimal("20"),
    Decimal("25"),
    Decimal("30"),
    Decimal("50"),
    Decimal("60"),
    Decimal("100"),
}


def _strip_boilerplate(text: str) -> str:
    """Remove disclaimer footer so policy boilerplate does not trigger false positives."""
    if not text:
        return ""
    idx = text.find("**Disclaimer:**")
    if idx != -1:
        text = text[:idx]
    text = re.sub(r"```[\s\S]*?```", " ", text)
    # Remove ISO dates (YYYY-MM-DD) so date digits are not treated as monetary claims
    text = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", " ", text)
    return text


def _parse_token_value(raw_num: str, suffix: str | None) -> Decimal | None:
    cleaned = raw_num.replace(",", "")
    try:
        val = Decimal(cleaned)
    except (InvalidOperation, ValueError):
        return None
    suf = (suffix or "").strip().lower()
    if suf in {"crore", "crores", "cr"}:
        val *= Decimal("10000000")
    elif suf in {"lakh", "lakhs", "lac", "l"}:
        val *= Decimal("100000")
    elif suf == "k":
        val *= Decimal("1000")
    return val


def extract_numbers_from_text(text: str) -> list[dict[str, Any]]:
    """Extract numeric/monetary claims from LLM prose for grounding checks."""
    body = _strip_boilerplate(text)
    extracted: list[dict[str, Any]] = []
    for match in _NUMBER_TOKEN_RE.finditer(body):
        raw = match.group(0).strip()
        currency = (match.group("currency") or "").strip()
        raw_num = match.group("num")
        suffix = (match.group("suffix") or "").strip()
        start, end = match.span()

        # Skip markdown ordered-list markers like "1. " at start of line
        if not currency and not suffix and match.group("sign") is None:
            before = body[max(0, start - 2):start]
            after = body[end:end + 2]
            if (start == 0 or before.endswith("\n")) and after.startswith(". "):
                continue

        # Skip 4-digit calendar years (1990..2099) when no currency/unit is attached
        if not currency and not suffix and re.fullmatch(r"(19|20)\d{2}", raw_num):
            continue

        val = _parse_token_value(raw_num, suffix)
        if val is None:
            continue
        if match.group("sign"):
            val = -val

        # Skip trivial small integers without currency or percentage/unit markers
        if not currency and not suffix and "." not in raw_num and abs(val) <= Decimal("10"):
            continue

        extracted.append(
            {
                "raw": raw,
                "value": val,
                "is_currency": bool(currency),
                "is_percent": suffix.lower() in {"%", "percent", "pct"},
            }
        )
    return extracted


def collect_grounded_numbers(fact_pack: dict[str, Any]) -> set[Decimal]:
    """Recursively gather every authoritative numeric value from a deterministic fact pack."""
    grounded: set[Decimal] = set(_BENCHMARK_NUMBERS)

    def _walk(node: Any) -> None:
        if isinstance(node, bool) or node is None:
            return
        if isinstance(node, (int, float, Decimal)):
            try:
                dec = Decimal(str(node))
            except (InvalidOperation, ValueError):
                return
            if not dec.is_finite():
                return
            grounded.add(dec)
            grounded.add(abs(dec))
            grounded.add(dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            grounded.add(abs(dec).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            grounded.add(dec.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
            grounded.add(abs(dec).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
            return
        if isinstance(node, dict):
            for v in node.values():
                _walk(v)
            return
        if isinstance(node, (list, tuple, set)):
            for item in node:
                _walk(item)

    _walk(fact_pack)
    return grounded


def _is_value_grounded(
    val: Decimal,
    grounded: set[Decimal],
    *,
    tolerance_pct: Decimal,
    abs_tolerance: Decimal,
) -> bool:
    if val in grounded or abs(val) in grounded:
        return True
    target = abs(val)
    for ref in grounded:
        ref_abs = abs(ref)
        diff = abs(target - ref_abs)
        if diff <= abs_tolerance:
            return True
        if ref_abs > 0 and (diff / ref_abs) * Decimal("100") <= tolerance_pct:
            return True
    return False


def verify_numbers_grounded(
    text: str,
    fact_pack: dict[str, Any],
    *,
    tolerance_pct: Decimal = Decimal("1.5"),
    abs_tolerance: Decimal = Decimal("1.0"),
) -> dict[str, Any]:
    """
    Verify that numeric claims in LLM prose trace back to the deterministic fact pack.
    Flags ungrounded/hallucinated figures and checks SEBI compliance.
    """
    violations: list[str] = []
    if text and SEBI_RESTRICTED_REGEX.search(text):
        violations.append("sebi_restricted_advice")

    extracted = extract_numbers_from_text(text)
    grounded_set = collect_grounded_numbers(fact_pack)

    matched: list[str] = []
    ungrounded: list[str] = []
    for item in extracted:
        val: Decimal = item["value"]
        raw: str = item["raw"]
        if _is_value_grounded(
            val,
            grounded_set,
            tolerance_pct=tolerance_pct,
            abs_tolerance=abs_tolerance,
        ):
            matched.append(raw)
        else:
            ungrounded.append(raw)

    if ungrounded:
        violations.append("ungrounded_numbers")

    return {
        "grounded": len(ungrounded) == 0 and "sebi_restricted_advice" not in violations,
        "numbers_grounded": len(ungrounded) == 0,
        "checked_count": len(extracted),
        "matched_numbers": matched,
        "ungrounded_numbers": ungrounded,
        "policy_violations": violations,
    }


def enforce_grounding_policy(
    text: str,
    fact_pack: dict[str, Any],
    *,
    mode: str = "flag",
) -> dict[str, Any]:
    """Apply SEBI and numeric grounding checks to LLM prose."""
    report = verify_numbers_grounded(text, fact_pack)
    sanitized = text

    if "sebi_restricted_advice" in report["policy_violations"]:
        sanitized = SEBI_REFUSAL
    elif report["ungrounded_numbers"]:
        listed = ", ".join(report["ungrounded_numbers"][:5])
        if mode == "reject":
            sanitized = (
                "I cannot display numeric figures that are not verified against your PocketFi records. "
                f"Unverified figure(s) blocked: {listed}. Please try asking for a summary of your tracked data."
            )
        else:
            sanitized = (
                f"{text}\n\n"
                f"_Note: Some figures ({listed}) could not be verified directly against your deterministic PocketFi snapshot._"
            )

    return {
        **report,
        "sanitized_text": sanitized,
        "mode": mode,
    }
