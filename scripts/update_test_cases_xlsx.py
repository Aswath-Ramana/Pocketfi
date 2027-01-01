#!/usr/bin/env python3
"""
Update docs/launch/PocketFi_Updated_Codebase_Test_Cases.xlsx for Stage B
and optionally merge Playwright test-result/results.json pass/fail & screenshot paths.
"""

from __future__ import annotations

import json
from pathlib import Path
import openpyxl
from openpyxl.styles import PatternFill, Font, Alignment

ROOT = Path(__file__).resolve().parents[1]
XLSX_PATH = ROOT / "docs" / "launch" / "PocketFi_Updated_Codebase_Test_Cases.xlsx"
RESULTS_JSON = ROOT / "test result" / "results.json"
SCREENSHOTS_DIR = ROOT / "test result" / "screenshots"

STAGE_B_UPDATES: dict[str, dict[str, str]] = {
    "UPD-001": {
        "Component / File": "HomeLandingPage.tsx",
        "Test Case Title": "Verify canonical 3D landing page hero, CTAs, Light/Dark themes, and mobile layout",
        "Expected Result": "Hero renders cleanly in Light and Dark themes with no horizontal overflow; Start Free -> /app/signup, Explore Features -> /features.",
    },
    "UPD-003": {
        "Component / File": "PublicMarketingPages.tsx (PricingPage) + billing.py",
        "Test Case Title": "Verify Free (₹0) vs Pro Monthly (₹49), Annual (₹499), and Lifetime (₹999) plans",
        "Expected Result": "Plan prices (₹0 / ₹49 / ₹499 / ₹999) and limits match backend /api/v1/billing/plans; no hardcoded promo codes.",
        "Test Data": "Free ₹0, Pro ₹49/mo, ₹499/yr, ₹999 lifetime",
    },
    "UPD-016": {
        "Component / File": "StandalonePages.tsx (SsoCallbackPage) + ClerkWrapper.tsx + clerkSso.ts",
        "Test Case Title": "Verify Google-only Clerk SSO callback and direct unauthenticated hit",
        "Test Steps": "1. Verify Google SSO button only (no Apple SSO).\n2. Open /app/sso/callback directly without active SSO session.",
        "Expected Result": "Only Google OAuth is offered; direct unauthenticated hit handles gracefully and redirects to /app/login.",
    },
    "UPD-044": {
        "Component / File": "SettingsPage.tsx + /api/v1/auth/privacy",
        "Test Case Title": "Verify auth-only privacy endpoint, 4 DPDP consent toggles, and retention schedule",
        "Expected Result": "Unauthenticated API returns 401; all 4 toggles (store_bank_sms, store_full_loan_numbers, arthur_ledger_context, personalized_insights) persist via PATCH /api/v1/auth/privacy.",
    },
    "UPD-045": {
        "Component / File": "SettingsPage.tsx + BillingWidgets.tsx + billing.ts",
        "Test Case Title": "Verify PocketFi Pro tab, live subscription status, cancel/reactivate, and CheckoutPanel",
        "Expected Result": "No mock preview/simulate buttons; live subscription details from /billing/status & /billing/manage; lifetime displays non-renewal state.",
    },
    "UPD-046": {
        "Component / File": "SettingsPage.tsx + authApi.ts (/account/export, /auth/delete-account)",
        "Test Case Title": "Verify DPDP JSON export, admin-only Demo Workspace preview, and Delete Account flow",
        "Expected Result": "DPDP export downloads pocketfi_dpdp_export_YYYY-MM-DD.json; Demo Workspace button visible to admins only; Delete Account requires ConfirmDialog.",
    },
    "UPD-048": {
        "Component / File": "AdminPage.tsx + admin.py + billing_pricing_service.py",
        "Test Case Title": "Verify non-admin guard, admin metrics, Pro pricing controls (₹49/₹499/₹999), and per-user overrides",
        "Expected Result": "Non-admins blocked (403 / access guard); admins can inspect users/payments and update global or per-user pro_monthly_inr, pro_annual_inr, pro_lifetime_inr.",
    },
}

NEW_CASES: list[list[str]] = [
    [
        "UPD-056",
        "Beta_Migration",
        "MIG-NEW-001",
        "/app/overview",
        "betaMigration.ts + AppShell.tsx",
        "Verify non-destructive beta localStorage backup and opt-in account import",
        "Browser has pocketfi_state_v2 with non-seed account/transaction/goal data.",
        "1. Sign in with authenticated account.\n2. Verify pocketfi_beta_backup_v2 is created without deleting pocketfi_state_v2.\n3. Click Import to Account banner.",
        "Non-seed records import idempotently; pocketfi_beta_migrated_v1 recorded; original beta backup preserved.",
        "pocketfi_state_v2",
        "Integration",
        "High",
    ],
    [
        "UPD-057",
        "Theme_Light_Dark",
        "THM-NEW-001",
        "/, /app/settings",
        "HomeLandingPage.tsx + PublicLayout.tsx + PocketFiContext.tsx",
        "Verify Light and Dark theme switching across public homepage and authenticated workspace",
        "Browser on / and signed-in /app/settings.",
        "1. Toggle theme between Light and Dark on /.\n2. Verify hero and preview surfaces adapt contrast.\n3. Toggle theme in /app/settings -> Theme & Appearance and refresh.",
        "Both Light and Dark themes render cleanly with readable contrast; preference persists in pocketfi_ui_prefs_v1.",
        "light / dark",
        "UI/Responsive",
        "High",
    ],
]


def load_playwright_results() -> dict[str, str]:
    if not RESULTS_JSON.exists():
        return {}
    try:
        data = json.loads(RESULTS_JSON.read_text(encoding="utf-8"))
    except Exception:
        return {}
    statuses: dict[str, str] = {}

    def walk_suites(suites: list[dict]) -> None:
        for s in suites:
            for spec in s.get("specs", []):
                title = spec.get("title", "")
                tc_id = title.split(" ", 1)[0].strip()
                if tc_id.startswith("UPD-"):
                    ok = spec.get("ok", False)
                    statuses[tc_id] = "Passed" if ok else "Failed"
            walk_suites(s.get("suites", []))

    walk_suites(data.get("suites", []))
    return statuses


def main() -> None:
    wb = openpyxl.load_workbook(XLSX_PATH)
    ws = wb["Updated_Codebase_Test_Cases"]

    headers = [ws.cell(7, col).value for col in range(1, ws.max_column + 1)]
    col_idx = {h: i + 1 for i, h in enumerate(headers) if h}

    if "Automation Status" not in col_idx:
        status_col = ws.max_column + 1
        ws.cell(7, status_col, "Automation Status")
        col_idx["Automation Status"] = status_col
    if "Screenshot Path" not in col_idx:
        shot_col = ws.max_column + 1
        ws.cell(7, shot_col, "Screenshot Path")
        col_idx["Screenshot Path"] = shot_col

    header_fill = PatternFill("solid", fgColor="065F46")
    header_font = Font(color="FFFFFF", bold=True)
    for col in (col_idx["Automation Status"], col_idx["Screenshot Path"]):
        cell = ws.cell(7, col)
        cell.fill = header_fill
        cell.font = header_font

    existing_ids: set[str] = set()
    for row in range(8, ws.max_row + 1):
        tc_id = ws.cell(row, 1).value
        if not tc_id:
            continue
        tc_id = str(tc_id).strip()
        existing_ids.add(tc_id)
        if tc_id in STAGE_B_UPDATES:
            for field, val in STAGE_B_UPDATES[tc_id].items():
                if field in col_idx:
                    ws.cell(row, col_idx[field], val)

    for case in NEW_CASES:
        if case[0] not in existing_ids:
            next_row = ws.max_row + 1
            for c_i, val in enumerate(case, start=1):
                cell = ws.cell(next_row, c_i, val)
                cell.alignment = Alignment(wrap_text=True, vertical="top")
            existing_ids.add(case[0])

    statuses = load_playwright_results()
    passed = 0
    failed = 0
    not_tested = 0

    pass_fill = PatternFill("solid", fgColor="D1FAE5")
    fail_fill = PatternFill("solid", fgColor="FEE2E2")
    pending_fill = PatternFill("solid", fgColor="F1F5F9")

    for row in range(8, ws.max_row + 1):
        tc_id = ws.cell(row, 1).value
        if not tc_id:
            continue
        tc_id = str(tc_id).strip()
        st = statuses.get(tc_id, "Not Tested")
        if st == "Passed":
            passed += 1
        elif st == "Failed":
            failed += 1
        else:
            not_tested += 1

        st_cell = ws.cell(row, col_idx["Automation Status"], st)
        st_cell.fill = pass_fill if st == "Passed" else fail_fill if st == "Failed" else pending_fill

        shot_file = SCREENSHOTS_DIR / f"{tc_id}.png"
        rel_shot = f"test result/screenshots/{tc_id}.png" if shot_file.exists() else "Pending run"
        ws.cell(row, col_idx["Screenshot Path"], rel_shot)

    total = passed + failed + not_tested
    ws.cell(5, 1, total)
    ws.cell(5, 6, passed)
    ws.cell(5, 7, failed)
    ws.cell(5, 8, not_tested)
    ws.cell(
        2,
        1,
        "Cross-referenced against PocketFi_Test_Cases_By_Page.xlsx | Updated for Stage B (Auth, Google SSO, ₹49/₹499/₹999 Billing, Admin Pricing, Beta Migration, Light/Dark Theme)",
    )

    wb.save(XLSX_PATH)
    print(f"Updated {XLSX_PATH}: total={total}, passed={passed}, failed={failed}, not_tested={not_tested}")


if __name__ == "__main__":
    main()
