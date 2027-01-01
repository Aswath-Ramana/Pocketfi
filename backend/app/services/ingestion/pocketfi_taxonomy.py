"""Canonical PocketFi expense/income taxonomy (mirrors frontend taxonomy.ts)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

_TAXONOMY_PATH = Path(__file__).resolve().parents[2] / "data" / "pocketfi_taxonomy.json"


@lru_cache(maxsize=1)
def _load() -> dict:
    with open(_TAXONOMY_PATH, encoding="utf-8") as f:
        return json.load(f)


def expense_taxonomy() -> dict[str, dict]:
    return _load()["expense"]


def income_taxonomy() -> dict[str, dict]:
    return _load()["income"]


def expense_category_aliases() -> dict[str, str]:
    return _load().get("expense_category_aliases") or {}


def subcategory_slug(label: str) -> str:
    import re

    slug = re.sub(r"[^a-z0-9]+", "_", (label or "").strip().lower()).strip("_")
    return slug or "uncategorized"


def resolve_expense_category_key(label_or_key: str) -> str:
    raw = (label_or_key or "").strip()
    if not raw:
        return "Misc"
    expense = expense_taxonomy()
    if raw in expense:
        return raw
    alias = expense_category_aliases().get(raw, raw)
    for key, meta in expense.items():
        if meta["label"] == alias:
            return key
    return "Misc"


def expense_category_label(category_key: str) -> str:
    expense = expense_taxonomy()
    if category_key in expense:
        return expense[category_key]["label"]
    return expense_category_aliases().get(category_key, category_key)


def expense_subcategories(category_key: str) -> list[str]:
    expense = expense_taxonomy()
    return list(expense.get(category_key, expense["Misc"])["subcategories"])


def resolve_expense_subcategory(subcategory: str, category_key: str) -> str:
    raw = (subcategory or "").strip()
    if not raw:
        return ""
    valid = expense_subcategories(category_key)
    if raw in valid:
        return raw
    for sub in valid:
        if sub.lower() == raw.lower():
            return sub
    return ""


def resolve_income_main_key(*, category: str | None = None, subcategory: str | None = None) -> str:
    cat = (category or "").strip()
    sub = (subcategory or "").strip()
    income = income_taxonomy()
    for key, meta in income.items():
        if cat and meta["label"] == cat:
            return key
        if sub and sub in meta["subcategories"]:
            return key
    if sub:
        for key, meta in income.items():
            if sub in meta["subcategories"]:
                return key
    if cat:
        for key, meta in income.items():
            for sub_name in meta["subcategories"]:
                if sub_name.lower() == cat.lower():
                    return key
    return "Other"


def income_category_label(main_key: str) -> str:
    income = income_taxonomy()
    return income.get(main_key, income["Other"])["label"]


def income_subcategories(main_key: str) -> list[str]:
    income = income_taxonomy()
    return list(income.get(main_key, income["Other"])["subcategories"])


_EXPENSE_SUBCATEGORY_CROSS_MAP: dict[str, tuple[str, str]] = {
    "groceries": ("Food", "Groceries"),
    "grocery": ("Food", "Groceries"),
    "vegetables": ("Food", "Groceries"),
    "vegetable": ("Food", "Groceries"),
    "veggies": ("Food", "Groceries"),
    "fruits": ("Food", "Groceries"),
    "supermarket": ("Food", "Groceries"),
    "kirana": ("Food", "Groceries"),
    "dairy": ("Food", "Groceries"),
    "dining": ("Food", "Dining"),
    "eating out": ("Food", "Dining"),
    "dinner": ("Food", "Dining"),
    "lunch": ("Food", "Dining"),
    "breakfast": ("Food", "Dining"),
    "snacks": ("Food", "Dining"),
    "cafe": ("Food", "Dining"),
    "coffee": ("Food", "Dining"),
    "restaurant": ("Food", "Dining"),
    "food delivery": ("Food", "Dining"),
    "subscription": ("Social", "Subscriptions"),
    "subscriptions": ("Social", "Subscriptions"),
    "streaming": ("Social", "Subscriptions"),
    "ott": ("Social", "Subscriptions"),
    "software": ("Social", "Subscriptions"),
    "saas": ("Social", "Subscriptions"),
    "outings": ("Social", "Outings"),
    "movies": ("Social", "Outings"),
    "cinema": ("Social", "Outings"),
    "events": ("Social", "Outings"),
    "entertainment": ("Social", "Outings"),
    "vacation": ("Travel", "Travel"),
    "holiday": ("Travel", "Travel"),
    "trip": ("Travel", "Travel"),
    "flights": ("Travel", "Travel"),
    "flight": ("Travel", "Travel"),
    "hotels": ("Travel", "Travel"),
    "hotel": ("Travel", "Travel"),
    "tickets": ("Travel", "Travel"),
    "train": ("Travel", "Travel"),
    "bus": ("Travel", "Travel"),
    "commute": ("Travel", "Commute"),
    "car": ("Travel", "Commute"),
    "bike": ("Travel", "Commute"),
    "fuel": ("Travel", "Commute"),
    "petrol": ("Travel", "Commute"),
    "diesel": ("Travel", "Commute"),
    "toll": ("Travel", "Commute"),
    "toll gate": ("Travel", "Commute"),
    "cab": ("Travel", "Commute"),
    "cab/auto": ("Travel", "Commute"),
    "auto": ("Travel", "Commute"),
    "taxi": ("Travel", "Commute"),
    "parking": ("Travel", "Commute"),
    "car service": ("Travel", "Commute"),
    "metro": ("Travel", "Commute"),
    "rent": ("Housing", "Rent"),
    "mortgage": ("Housing", "Rent"),
    "maintenance": ("Housing", "Rent"),
    "society maintenance": ("Housing", "Rent"),
    "housekeeping": ("Housing", "Rent"),
    "maid": ("Housing", "Rent"),
    "utilities": ("Housing", "Utilities"),
    "home utilities": ("Housing", "Utilities"),
    "electricity": ("Housing", "Utilities"),
    "water": ("Housing", "Utilities"),
    "gas": ("Housing", "Utilities"),
    "recharge": ("Housing", "Utilities"),
    "mobile recharge": ("Housing", "Utilities"),
    "broadband": ("Housing", "Utilities"),
    "wifi": ("Housing", "Utilities"),
    "internet": ("Housing", "Utilities"),
    "telecom": ("Housing", "Utilities"),
    "fitness": ("Health", "Fitness"),
    "gym": ("Health", "Fitness"),
    "yoga": ("Health", "Fitness"),
    "sports": ("Health", "Fitness"),
    "medical": ("Health", "Medical"),
    "hospital": ("Health", "Medical"),
    "medicine": ("Health", "Medical"),
    "medicines": ("Health", "Medical"),
    "pharmacy": ("Health", "Medical"),
    "doctor": ("Health", "Medical"),
    "dental": ("Health", "Medical"),
    "diagnostics": ("Health", "Medical"),
    "lab": ("Health", "Medical"),
    "clinic": ("Health", "Medical"),
    "health": ("Health", "Medical"),
    "clothes": ("Shopping", "Clothes"),
    "clothing": ("Shopping", "Clothes"),
    "apparel": ("Shopping", "Clothes"),
    "shoes": ("Shopping", "Clothes"),
    "footwear": ("Shopping", "Clothes"),
    "fashion": ("Shopping", "Clothes"),
    "personal care": ("Shopping", "Personal care"),
    "grooming": ("Shopping", "Personal care"),
    "cosmetics": ("Shopping", "Personal care"),
    "salon": ("Shopping", "Personal care"),
    "electronics": ("Shopping", "Personal care"),
    "appliances": ("Shopping", "Personal care"),
    "gadgets": ("Shopping", "Personal care"),
    "sip": ("Investments", "SIPs"),
    "sips": ("Investments", "SIPs"),
    "mutual fund": ("Investments", "SIPs"),
    "stocks": ("Investments", "SIPs"),
    "etf": ("Investments", "SIPs"),
    "deposits": ("Investments", "Deposits"),
    "deposit": ("Investments", "Deposits"),
    "fd": ("Investments", "Deposits"),
    "rd": ("Investments", "Deposits"),
    "ppf": ("Investments", "Deposits"),
    "chit": ("Investments", "Deposits"),
    "emi": ("Misc", "Fees"),
    "loan": ("Misc", "Fees"),
    "interest": ("Misc", "Fees"),
    "fees": ("Misc", "Fees"),
    "charges": ("Misc", "Fees"),
    "bank charges": ("Misc", "Fees"),
    "tax": ("Misc", "Fees"),
    "taxes": ("Misc", "Fees"),
    "insurance": ("Misc", "Fees"),
}

_EXPENSE_MAIN_CATEGORY_MAP: dict[str, tuple[str, str, bool]] = {
    "food": ("Food", "Dining", True),
    "food & dining": ("Food", "Dining", True),
    "dining": ("Food", "Dining", True),
    "eating out": ("Food", "Dining", True),
    "restaurant": ("Food", "Dining", True),
    "restaurants": ("Food", "Dining", True),
    "groceries": ("Food", "Groceries", True),
    "grocery": ("Food", "Groceries", True),
    "groceries & essentials": ("Food", "Groceries", True),
    "health": ("Health", "Medical", True),
    "health & medical": ("Health", "Medical", True),
    "healthcare": ("Health", "Medical", True),
    "medical": ("Health", "Medical", True),
    "fitness": ("Health", "Fitness", True),
    "transport": ("Travel", "Commute", True),
    "transportation": ("Travel", "Commute", True),
    "travel & transport": ("Travel", "Commute", True),
    "commute": ("Travel", "Commute", True),
    "automobile": ("Travel", "Commute", True),
    "vehicle": ("Travel", "Commute", True),
    "travel": ("Travel", "Travel", True),
    "vacation": ("Travel", "Travel", True),
    "household": ("Housing", "Rent", False),
    "home": ("Housing", "Rent", False),
    "housing": ("Housing", "Rent", False),
    "housing & utilities": ("Housing", "Utilities", True),
    "household & utilities": ("Housing", "Utilities", True),
    "utilities": ("Housing", "Utilities", True),
    "bills & utilities": ("Housing", "Utilities", True),
    "subscriptions": ("Social", "Subscriptions", True),
    "bills & subscriptions": ("Social", "Subscriptions", True),
    "apparel": ("Shopping", "Clothes", True),
    "clothing": ("Shopping", "Clothes", True),
    "clothes": ("Shopping", "Clothes", True),
    "fashion": ("Shopping", "Clothes", True),
    "shopping & clothes": ("Shopping", "Clothes", True),
    "shopping": ("Shopping", "Personal care", False),
    "shopping & personal": ("Shopping", "Personal care", False),
    "personal care": ("Shopping", "Personal care", True),
    "electronics": ("Shopping", "Personal care", True),
    "social": ("Social", "Outings", False),
    "social life": ("Social", "Outings", False),
    "social life & entertainment": ("Social", "Outings", False),
    "entertainment": ("Social", "Outings", False),
    "entertainment & social": ("Social", "Outings", False),
    "fun": ("Social", "Outings", False),
    "leisure": ("Social", "Outings", False),
    "events": ("Social", "Outings", False),
    "gifts": ("Social", "Outings", False),
    "investments": ("Investments", "SIPs", False),
    "investments & savings": ("Investments", "SIPs", False),
    "savings": ("Investments", "Deposits", False),
    "financial": ("Misc", "Fees", True),
    "loans": ("Misc", "Fees", True),
    "emi": ("Misc", "Fees", True),
    "tax": ("Misc", "Fees", True),
    "taxes": ("Misc", "Fees", True),
    "fees": ("Misc", "Fees", True),
    "insurance": ("Misc", "Fees", True),
    "bills": ("Misc", "Fees", False),
    "education": ("Misc", "Other", False),
    "education & learning": ("Misc", "Other", False),
}

_INCOME_SOURCE_MAP: dict[str, tuple[str, str, bool]] = {
    "salary": ("Earned", "Salary", True),
    "payroll": ("Earned", "Salary", True),
    "wages": ("Earned", "Salary", True),
    "stipend": ("Earned", "Salary", True),
    "earned": ("Earned", "Salary", True),
    "earned income": ("Earned", "Salary", True),
    "bonus": ("Earned", "Bonus & Incentives", True),
    "incentive": ("Earned", "Bonus & Incentives", True),
    "incentives": ("Earned", "Bonus & Incentives", True),
    "bonus & incentives": ("Earned", "Bonus & Incentives", True),
    "freelance": ("Earned", "Freelance / Consulting", True),
    "consulting": ("Earned", "Freelance / Consulting", True),
    "freelance / consulting": ("Earned", "Freelance / Consulting", True),
    "business": ("Earned", "Business Income", True),
    "business income": ("Earned", "Business Income", True),
    "dividend": ("Investment", "Dividends", True),
    "dividends": ("Investment", "Dividends", True),
    "interest": ("Investment", "Interest Income", True),
    "interest income": ("Investment", "Interest Income", True),
    "fd interest": ("Investment", "Interest Income", True),
    "capital gains": ("Investment", "Capital Gains", True),
    "capital gain": ("Investment", "Capital Gains", True),
    "rent": ("Investment", "Rental Income", True),
    "rental": ("Investment", "Rental Income", True),
    "rental income": ("Investment", "Rental Income", True),
    "investment": ("Investment", "Interest Income", False),
    "investment income": ("Investment", "Interest Income", False),
    "refund": ("Other", "Refunds & Cashbacks", True),
    "refunds": ("Other", "Refunds & Cashbacks", True),
    "cashback": ("Other", "Refunds & Cashbacks", True),
    "refunds & cashbacks": ("Other", "Refunds & Cashbacks", True),
    "reimbursement": ("Other", "Refunds & Cashbacks", True),
    "insurance": ("Other", "Refunds & Cashbacks", True),
    "allowance": ("Other", "Gifts & Allowances", True),
    "gift": ("Other", "Gifts & Allowances", True),
    "gifts": ("Other", "Gifts & Allowances", True),
    "gifts & allowances": ("Other", "Gifts & Allowances", True),
}


def map_external_source_taxonomy(
    *,
    raw_category: str | None,
    raw_subcategory: str | None,
    category_type: str,
) -> tuple[str, str, bool] | None:
    """
    Map external expense-tracker / bank statement (category, subcategory) pairs into
    PocketFi's canonical (category_key, subcategory, is_specific) tuple.
    """
    import re

    cat_norm = re.sub(r"\s+", " ", (raw_category or "").strip().lower())
    sub_norm = re.sub(r"\s+", " ", (raw_subcategory or "").strip().lower())
    if not cat_norm and not sub_norm:
        return None

    if category_type == "income":
        for token in (sub_norm, cat_norm):
            if token and token in _INCOME_SOURCE_MAP:
                return _INCOME_SOURCE_MAP[token]
        return None

    # 1. Specific subcategory overrides (e.g. Household -> Vegetables => Food/Groceries, Household -> Subscription => Social/Subscriptions)
    if sub_norm and sub_norm in _EXPENSE_SUBCATEGORY_CROSS_MAP:
        ck, sub = _EXPENSE_SUBCATEGORY_CROSS_MAP[sub_norm]
        return ck, sub, True

    # 2. Main category mapping (handles custom subcategories such as family member names under Health)
    if cat_norm in _EXPENSE_MAIN_CATEGORY_MAP:
        ck, default_sub, is_spec = _EXPENSE_MAIN_CATEGORY_MAP[cat_norm]
        if sub_norm in ("others", "other", "misc", "miscellaneous", "general"):
            is_spec = False
        return ck, default_sub, is_spec

    # 3. Direct canonical key/label fallback
    resolved_key = resolve_expense_category_key(raw_category or "")
    if resolved_key != "Misc":
        resolved_sub = resolve_expense_subcategory(raw_subcategory or "", resolved_key)
        subs = expense_subcategories(resolved_key)
        return resolved_key, (resolved_sub or (subs[0] if subs else "Other")), bool(resolved_sub)

    return None
