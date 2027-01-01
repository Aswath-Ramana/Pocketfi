"""PocketFi curated merchant → taxonomy mappings (word-boundary matched)."""

from __future__ import annotations

import re

TRUSTED_MERCHANT_EXPENSE: dict[str, tuple[str, str]] = {
    "swiggy instamart": ("Food", "Groceries"),
    "instamart": ("Food", "Groceries"),
    "blinkit": ("Food", "Groceries"),
    "bigbasket": ("Food", "Groceries"),
    "zepto": ("Food", "Groceries"),
    "jiomart": ("Food", "Groceries"),
    "smart bazaar": ("Food", "Groceries"),
    "smart bazzar": ("Food", "Groceries"),
    "dmart": ("Food", "Groceries"),
    "d mart": ("Food", "Groceries"),
    "aavin": ("Food", "Groceries"),
    "swiggy": ("Food", "Dining"),
    "zomato": ("Food", "Dining"),
    "dominoes": ("Food", "Dining"),
    "dominos": ("Food", "Dining"),
    "a2b": ("Food", "Dining"),
    "adyar ananda bhavan": ("Food", "Dining"),
    "saravana bhavan": ("Food", "Dining"),
    "chai kings": ("Food", "Dining"),
    "baskin robins": ("Food", "Dining"),
    "baskin robbins": ("Food", "Dining"),
    "ibaco": ("Food", "Dining"),
    "chinese wok": ("Food", "Dining"),
    "kailash parbat": ("Food", "Dining"),
    "kailash prabat": ("Food", "Dining"),
    "netflix": ("Social", "Subscriptions"),
    "spotify": ("Social", "Subscriptions"),
    "prime video": ("Social", "Subscriptions"),
    "cursor ai": ("Social", "Subscriptions"),
    "cursor pro": ("Social", "Subscriptions"),
    "claude": ("Social", "Subscriptions"),
    "anthropic": ("Social", "Subscriptions"),
    "chatgpt": ("Social", "Subscriptions"),
    "openai": ("Social", "Subscriptions"),
    "google cloud": ("Social", "Subscriptions"),
    "gcp": ("Social", "Subscriptions"),
    "google ai": ("Social", "Subscriptions"),
    "pvr": ("Social", "Outings"),
    "inox": ("Social", "Outings"),
    "bookmyshow": ("Social", "Outings"),
    "easy buy": ("Shopping", "Clothes"),
    "myntra": ("Shopping", "Clothes"),
    "ajio": ("Shopping", "Clothes"),
    "zudio": ("Shopping", "Clothes"),
    "pantaloons": ("Shopping", "Clothes"),
    "westside": ("Shopping", "Clothes"),
    "max fashion": ("Shopping", "Clothes"),
    "amazon": ("Shopping", "Personal care"),
    "flipkart": ("Shopping", "Personal care"),
    "nykaa": ("Shopping", "Personal care"),
    "green trends": ("Shopping", "Personal care"),
    "uber": ("Travel", "Commute"),
    "ola": ("Travel", "Commute"),
    "rapido": ("Travel", "Commute"),
    "fastag": ("Travel", "Commute"),
    "fast tag": ("Travel", "Commute"),
    "irctc": ("Travel", "Travel"),
    "makemytrip": ("Travel", "Travel"),
    "goibibo": ("Travel", "Travel"),
    "redbus": ("Travel", "Travel"),
    "airtel": ("Housing", "Utilities"),
    "jio": ("Housing", "Utilities"),
    "eb bill": ("Housing", "Utilities"),
    "tneb": ("Housing", "Utilities"),
    "bescom": ("Housing", "Utilities"),
    "urban company": ("Housing", "Utilities"),
    "pharmacy": ("Health", "Medical"),
    "apollo": ("Health", "Medical"),
    "aravind hospital": ("Health", "Medical"),
    "medplus": ("Health", "Medical"),
    "pharmeasy": ("Health", "Medical"),
    "netmeds": ("Health", "Medical"),
    "1mg": ("Health", "Medical"),
    "healthify": ("Health", "Fitness"),
    "cult.fit": ("Health", "Fitness"),
}

TRUSTED_MERCHANT_INCOME: dict[str, tuple[str, str]] = {
    "salary": ("Earned", "Salary"),
    "payroll": ("Earned", "Salary"),
    "bonus": ("Earned", "Bonus & Incentives"),
    "freelance": ("Earned", "Freelance / Consulting"),
    "dividend": ("Investment", "Dividends"),
    "fd interest": ("Investment", "Interest Income"),
    "interest": ("Investment", "Interest Income"),
    "rental": ("Investment", "Rental Income"),
    "refund": ("Other", "Refunds & Cashbacks"),
    "cashback": ("Other", "Refunds & Cashbacks"),
    "reimbursement": ("Other", "Refunds & Cashbacks"),
}


def _compile_merchant_patterns(table: dict[str, tuple[str, str]]) -> list[tuple[re.Pattern[str], tuple[str, str]]]:
    ordered = sorted(table.items(), key=lambda kv: len(kv[0]), reverse=True)
    return [
        (re.compile(rf"(?<![a-z0-9]){re.escape(needle)}(?![a-z0-9])", re.I), pair)
        for needle, pair in ordered
    ]


_EXPENSE_PATTERNS = _compile_merchant_patterns(TRUSTED_MERCHANT_EXPENSE)
_INCOME_PATTERNS = _compile_merchant_patterns(TRUSTED_MERCHANT_INCOME)


def trusted_merchant_pair(*, merchant: str, narration: str, category_type: str) -> tuple[str, str] | None:
    hay = f"{merchant} {narration}".lower()
    patterns = _INCOME_PATTERNS if category_type == "income" else _EXPENSE_PATTERNS
    for regex, pair in patterns:
        if regex.search(hay):
            return pair
    return None
