# Pocketfi — Product Requirements Document (V1)

## 1. Vision
Pocketfi is a commercial, multi-tenant SaaS suite built for disciplined personal finance and daily life execution. It pairs two focused, installable PWAs on top of one shared FastAPI backend, one Supabase PostgreSQL database, and one shared design system.

## 2. Applications

### 2.1 `apps/finance-planner` — Wealth & Cashflow Planner
- **Income & Expense Ledger**: Full CRUD ledger with explicit transfer exclusion so credit card payments and FD renewals do not double-count cashflow.
- **Zero-Based Monthly & Annual Budgeting**: `JAN`–`DEC` allocation matrix with planned vs. actual variance tracking.
- **Net Worth Snapshots**: Point-in-time tracking of liquid vs. illiquid assets minus liabilities.
- **Debt Command & FD vs. Loan Prepayment Simulator**: Interactive calculator supporting pre-tax and post-tax return comparisons.
- **Asset Allocation & Rebalancing Drift**: Target vs. actual allocation buckets across `<3y`, `3–5y`, and `>6y` horizons.
- **Financial Goals, Step-Up SIP & FIRE Projections**: Step-up SIP modeling plus Lean, Standard, FAT, and Coast FIRE targets.

### 2.2 `apps/routine-os` — Daily Routine & Life OS
- **Today Command View**: Incomplete habits, calorie/protein rings, due spaced-repetition (SRS) reviews, and evening check-in.
- **Habit Matrix & Streaks**: Pillar-grouped daily toggles, day/week/month completion percentages, and Top 5 habits focus.
- **Health Profile & Food Log**: BMI and Mifflin-St Jeor BMR/TDEE/deficit targets with daily meal/macro logging.
- **Spaced-Repetition Learning Log**: Review scheduling at `1d`, `3d`, `7d`, and `21d` intervals.
- **Reading / Books Library & Mindfulness Log**: Reading progress and mindfulness session tracking.
- **Read-Only Finance Summary Strip**: Consumes a read-only summary endpoint from the `finance-planner` API (never duplicates expense/ledger tables).

## 3. Non-Functional Requirements
- **Multi-Tenancy**: Strict per-user data isolation enforced at both the API layer (`user_id` from verified JWT `sub`) and PostgreSQL RLS.
- **Precision**: Exact decimal (`NUMERIC`) arithmetic for INR values; `tabular-nums` in all UI displays.
- **Accessibility & Responsiveness**: Mobile, tablet, and desktop layouts; WCAG-conscious contrast; light/dark theme; full loading/empty/error/success states.
- **Installability**: Both apps ship as PWAs.

## 4. Explicit V1 Exclusions
- **FIDOK Vault Data**: Do NOT store raw PAN, Aadhaar, passport, or card numbers in V1.
- Duplicating ledger/expense tables inside `apps/routine-os`.
