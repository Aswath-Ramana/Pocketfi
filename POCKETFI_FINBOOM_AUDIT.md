# PocketFi Architecture, Design & Feature Inventory Audit (FinBoom Comparison)

Read-only audit verified directly against source files, migrations, configs, routes, and deploy scripts. No existing repository files were modified.

> **Repository topology note:** The workspace root (`/Users/aswath/Downloads/pocketfi_g`) holds the Vite + React 19 frontend (`src/`), FastAPI backend (`backend/`), PostgreSQL schema (`db/`), docs (`docs/`), and Playwright E2E suite (`e2e/`). A nested `pocketfi/` directory contains the deployment/infra mirror (`docker-compose.yml`, `deploy/`, `.github/workflows/`, `frontend/`, `backend/`).

Status legend:
- `[Shipped]` — fully implemented end-to-end (UI + API + DB)
- `[Partial]` — partially built, mock/static data, or UI-only/API-only
- `[Planned]` — mentioned in docs/TODOs/stubs only
- `[Missing]` — not present in the repo

---

## 1. Design System & UX

### Color Palette, Theme Switching & Semantic Colors
- **Status:** `[Shipped]` — Tailwind CSS v4 with `@custom-variant dark (&:where(.dark, .dark *));` (`src/index.css`).
- **Light mode:** Page background `#f8f9fa`, body text `#09090b`, card surface `bg-white`, borders `zinc-200`, muted text `zinc-500` (`src/index.css`, `src/components/AppShell.tsx`).
- **Dark mode:** Page background `#09090b`, body text `#f4f4f5`, card surface `bg-zinc-900`, borders `zinc-800`, public dark architectural surface `#070a09` (`src/index.css`).
- **Primary brand / accent:** Emerald (`#059669` light focus ring & PWA `theme_color`, `#10b981` dark focus ring; `emerald-600` primary actions, `emerald-50` / `emerald-950/50` active nav states).
- **Semantic colors:** Amber for warnings/demo/offline banners (`amber-50` / `amber-950/40`), Red for destructive/sign-out (`red-600` / `red-400`), Zinc neutral scale for structural chrome (`src/components/AppShell.tsx`, `src/components/GlobalFloatingWidgets.tsx`).
- **Theme switching:** `light` | `dark` | `system` supported in `AppShell` profile menu and Settings (`src/components/AppShell.tsx`, `src/types.ts`).

### Typography & Accessibility
- **Status:** `[Shipped]` — Loaded via Google Fonts in `index.html` and mapped in `src/index.css`:
  - `--font-display`: `Plus Jakarta Sans` (headings `h1–h4`, `text-wrap: balance`)
  - `--font-sans`: `DM Sans` (body/UI)
  - `--font-mono`: `JetBrains Mono` (numbers, IDs, dates, keyboard hints)
- **Tabular numbers:** `.tabular-nums` (`font-variant-numeric: tabular-nums`) applied across balances, KPIs, streaks, and calculators (`src/index.css`, `src/components/AppShell.tsx`, `src/components/GlobalFloatingWidgets.tsx`).
- **Text scaling & density:** `html[data-text-size="compact" | "normal" | "large"]` scales root font size (`14px` / `15px` / `16.5px`). Density tokens `.density-cozy` and `.density-compact` adjust `--cell-py`, `--card-pad`, and `--section-gap` (`src/index.css`).
- **Reduced motion & focus:** `@media (prefers-reduced-motion: reduce)` disables shimmer/transitions; `:focus-visible` uses a `2px` emerald outline (`src/index.css`).

### Navigation Architecture & PWA
- **Routing:** Client-side hash/path routing inside `src/App.tsx` (`PocketFiRouter`) separating public marketing/SEO routes (`/`, `/features`, `/pricing`, `/security`, `/about`, `/contact`, `/faq`, `/terms`, `/privacy`, `/refund-policy`, `/cancellation-policy`, `/tools/*`, `/learn/*`), standalone auth/billing routes (`/app/login`, `/app/signup`, `/app/onboarding`, `/app/sso/callback`, `/app/billing/*`), and authenticated app routes (`/app/overview`, `/app/assets`, `/app/ledger`, `/app/budget`, `/app/goals`, `/app/fire`, `/app/arthur`, `/app/import`, `/app/calculators`, `/app/learning`, `/app/settings`, `/app/feedback`, `/app/admin`).
- **Desktop navigation:** Fixed full-height collapsible left sidebar (`248px` expanded / `68px` collapsed) grouped into *Overview*, *My Money* (Transactions, Budget), *Plan* (Portfolio, Goals), *Intelligence* (Arthur), *Learn* (Learning), plus footer links (Feedback, Settings, Admin for admin role). Sticky top bar (`h-14`) with sidebar toggle, page title, `⌘K` command palette trigger, privacy mask toggle, daily check-in popover, notifications popover, and profile menu (`src/components/AppShell.tsx`).
- **Mobile navigation:** Sticky 5-slot bottom bar (`Overview`, `Ledger`, center `+` Quick Add, `FIRE`, `More`) opening a 3-column grid sheet for all remaining routes (`src/components/AppShell.tsx`).
- **Floating Action Buttons (FAB):** Desktop bottom-right green Quick Actions FAB (`Add Transaction`, `Add Holding`, `Add Goal`, `Import Statement`, `Ask Arthur`) and mobile floating Arthur AI chat drawer above the bottom bar (`src/components/GlobalFloatingWidgets.tsx`).
- **PWA:** `[Partial]` — `public/manifest.webmanifest` and `public/icon.svg` exist (`display: "standalone"`, `start_url: "/#/app/overview"`, linked from `index.html`), **but no service worker (`sw.js`/Workbox) exists** in `src/`, `public/`, or `index.html` (offline writes rely on an in-app queue banner in `src/components/GlobalFloatingWidgets.tsx` and `src/services/offlineQueue.ts`).

### Dashboard Layout, Quick-Add, Privacy Mask & Inline Calculators
- **Dashboard & widgets:** Scrollable `max-w-[1360px]` main canvas with offline sync banner, admin Demo Workspace banner, beta local-data migration banner, and `OverviewPage` widgets (`src/components/AppShell.tsx`, `src/pages/OverviewPage.tsx`).
- **Quick-add flows:** `⌘K` `CommandPalette`, `QuickAddSheet`, `TransactionModal`, `SmsParserModal`, `QuickAssetModal`, and `QuickGoalModal` (`src/App.tsx`, `src/components/Overlays.tsx`, `src/components/TransactionModal.tsx`, `src/components/GlobalFloatingWidgets.tsx`).
- **Privacy / mask-numbers mode:** `[Shipped]` — Top-bar eye toggle masks currency figures as `₹ ••••••` / `₹ ••••` via `formatINR` / `formatINRCompact` (`src/components/AppShell.tsx`, `src/utils/format.ts`).
- **Inline calculators:** `[Shipped]` — Interactive 10-tab `CalculatorWorkbench` embedded in both `/app/calculators` and public `/tools/*` routes (`src/components/CalculatorWorkbench.tsx`).

### Charting & Visualization Inventory
- **Library:** `recharts` (`^3.11.3`) for all data charts; `three` (`^0.188.0`) for the public landing page 3D hero scene (`package.json`, `src/components/public/HeroWealthScene3D.tsx`).
- **Every implemented chart type:**
  - `ComposedChart` — `src/pages/OverviewPage.tsx:405` (monthly cashflow series)
  - `AreaChart` — `src/pages/OverviewPage.tsx:539` (stacked area breakdown), `src/pages/GoalsFirePage.tsx:393` (FIRE Monte Carlo fan chart), `src/components/public/ProductPreviewStage.tsx:174` (net worth preview)
  - `PieChart` — `src/pages/OverviewPage.tsx:454`, `src/pages/AssetsPage.tsx:245`, `src/pages/LedgerPage.tsx:578`, `src/components/public/ProductPreviewStage.tsx:307`
  - `BarChart` — `src/pages/LedgerPage.tsx:492`, `src/components/CalculatorWorkbench.tsx:421`, `src/components/public/CalculatorShowcase.tsx:234`
  - **Three.js WebGL 3D scene** — `src/components/public/HeroWealthScene3D.tsx` (animated growth/allocation bars, rounded ledger card texture, torus ring, trend tube)
  - *Not used:* `LineChart`, `RadarChart`, `ScatterChart`, `RadialBarChart`, `Treemap`.

---

## 2. Tech Stack, Architecture & Hosting

### Repository / App Structure
- **Not a multi-app monorepo** (no `apps/` or `services/` directories for separate apps like Routine OS). It is a single product repo with:
  - Root Vite + React frontend (`src/`, `index.html`, `vite.config.ts`)
  - FastAPI backend (`backend/main.py`, `backend/app/`)
  - Standalone background worker (`backend/worker.py`, `backend/app/workers/job_service.py`)
  - Canonical PostgreSQL schema & patches (`db/`)
  - Playwright E2E suite (`e2e/`)
  - Deployment mirror (`pocketfi/` containing `docker-compose.yml`, `deploy/`, `.github/workflows/`, `frontend/`, `backend/`).

### Frontend Stack
- **Framework / Bundler:** React `19.0.1`, TypeScript `7.0.2`, Vite `8.3.0`, `@tailwindcss/vite` `4.3.3` (`package.json`, `vite.config.ts`).
- **State / API:** React Context (`src/store/PocketFiContext.tsx`) + custom modular API clients (`src/services/api/*.ts`, `src/services/api/endpoints.ts`). No TanStack Query / Redux / Zustand in root `package.json`.
- **UI / Animation / Auth / Charts:** Custom Tailwind primitives (`src/components/ui.tsx`), `lucide-react` `0.546.0`, `motion` `15.0.4`, `@clerk/clerk-react` `5.61.12`, `recharts` `3.11.3`, `three` `0.188.0`, `@google/genai` `2.4.0` (`package.json`).

### Backend Stack
- **Framework:** FastAPI (`>=0.110.0`), Uvicorn, Pydantic v2 (`backend/requirements.txt`), 176 route decorators across 28 router modules in `backend/app/api/v1/`.
- **ORM / Migrations / DB:** SQLAlchemy 2.0 (`psycopg2-binary` sync + `asyncpg` installed), Alembic with **32 migrations** (`backend/alembic/versions/`), PostgreSQL 16 (`postgres:16-alpine` in `pocketfi/docker-compose.yml`).
- **RLS / Multi-tenancy:** `[Shipped]` — Every core table carries `user_id` + tenant FKs (`20261018_0024_tenant_fk_and_razorpay_ids.py`) and **PostgreSQL Row-Level Security policies** are enabled across 35 tenant-scoped tables using `current_setting('app.current_user_id', true)` (`backend/alembic/versions/20261231_0031_postgres_rls.py`).
- **Background jobs / cron:** `[Shipped]` — Dedicated durable worker loop (`backend/worker.py`, `backend/app/workers/job_service.py`) processing `BackgroundJob` queue, domain outbox, email outbox, and daily activity reminders on a poll tick with heartbeat keepalive (`scripts/worker_healthcheck.py`).
- **Caching & Rate limiting:** `[Shipped]` — Redis / Upstash Redis (`redis>=5.0.0`, `upstash-redis`, `upstash-ratelimit`) with in-memory fallback (`backend/app/core/config.py`, `backend/app/core/rate_limiter.py`, `backend/app/services/cache_service.py`). Tiered limits: auth (20/m), anonymous (60/m), authenticated user (120/m), Arthur AI (6 free / 15 premium / 30 pro per min).

### Auth & Security
- **Providers:** Clerk SSO (JWT/JWKS verification via `CLERK_ISSUER`, `CLERK_JWKS_URL`) + native Email/Password with OTP verification, forgot/reset password, and login lockout after 3 failed attempts for 5 minutes (`backend/app/api/v1/auth/`, `backend/app/core/config.py`).
- **PIN / Biometrics:** `[Missing]` — Not present in repo.
- **Sessions:** `HttpOnly` cookie (`pocketfi_session`, `SameSite=lax`, `Secure` forced in production) + HS256 JWT with optional `SESSION_UNTIL_SIGN_OUT` revocation via `token_version` (`backend/app/core/config.py`).
- **Data export & account deletion (DPDP):** `[Shipped]` — Streaming JSON account export at `GET /api/v1/account/export` (`backend/app/api/v1/account_data.py`), account suspension/deletion at `/api/v1/auth/delete-account` with `erasure_service.py` and `test_dpdp_erasure.py`.

### Hosting & Deployment
- **Cloud / Containers:** GCP Compute Engine VM running Docker Compose with 4 services: `db` (`postgres:16-alpine`), `backend` (1GB/1CPU), `worker` (512MB/0.5CPU), `frontend` (Nginx, 256MB/0.5CPU), all bound to `127.0.0.1` (`pocketfi/docker-compose.yml`).
- **Reverse Proxy / TLS:** Host-level Caddy (`pocketfi/deploy/Caddyfile`, `Caddyfile.uat`) terminating HTTPS for `pocketfi.in` / `www.pocketfi.in` / `api.pocketfi.in` with HSTS, CSP, `X-Frame-Options: DENY`, `max_size 10MB`.
- **CI/CD:** GitHub Actions workflows in `pocketfi/.github/workflows/`: `merge-gate.yml`, `correctness-gates.yml`, `schema.yml`, `deploy-production.yml` (verifies GHCR images by SHA and SSHs via GCP IAP tunnel).
- **Monitoring / Email / Errors:** Sentry SDK (`sentry-sdk[fastapi]`), structured JSON logging + `/metrics` endpoint gated by `METRICS_SECRET_TOKEN` (`backend/app/core/config.py`, `backend/app/core/observability.py`), SMTP email delivery via durable `EmailOutbox` (`backend/app/services/email.py`).

### Billing & Plans
- **Gateway:** Razorpay Standard Checkout (`razorpay>=1.4.2`) with order creation, HMAC signature verification, and raw-body idempotent webhooks (`backend/app/api/v1/payments.py`, `backend/app/api/v1/billing.py`, `backend/app/services/razorpay_service.py`).
- **Active Tiers (`backend/app/services/billing_service.py`, `backend/app/core/entitlements.py`):**
  - `free` (₹0): 10 accounts, 3 CCs, 3 wallets, 10 assets, 10 liabilities, 2 goals (+up to 2 earned via XP/credit cycles), 7 main budgets (3 subcategories each), 5 CSV imports/mo (+up to 2 earned), 10 Arthur msgs/mo, 1 export/mo.
  - `pro_monthly` (₹49/mo), `pro_annual` (₹499/yr), `pro_lifetime` (₹999 one-time): unlimited accounts/goals/budgets/imports/exports, 500 Arthur msgs/mo, Net Worth history, Monte Carlo FIRE, Monthly Review, Proactive Insights, Advanced Health Score, Auto-Allocate.
  - Retired/legacy plans remain resolvable (`wealth_*`, `pro_quarterly`, `pro_semiannual`, `founder_annual`, `founder_lifetime`).
- **Trials & Dynamic Pricing:** 7-day trial constant (`TRIAL_DAYS = 7`) and DB-backed global/per-user price overrides (`BillingPricingConfig`, `UserPricingOverride` in `backend/app/services/billing_pricing_service.py`).

---

## 3. Feature Matrix (Verify Every Category Against Repo Code)

### Net Worth & Dashboard
- **Consolidated net worth:** `[Shipped]` — Real-time aggregation of accounts, assets, and liabilities in `backend/app/services/portfolio_aggregation_service.py` and `src/pages/OverviewPage.tsx`.
- **Historical snapshots (manual/auto/backdated):** `[Partial]` — `NetWorthSnapshot` table (`backend/app/models/finance.py:211`) and `snapshot_service.py` exist, gated behind `net_worth_history` entitlement; automated daily cron snapshotting is not wired in `job_service.py`.
- **Health score / financial essentials:** `[Shipped]` — 5-dimension "PocketFi Score" (0–100) covering Cash Flow, Emergency Fund months, Debt Ratio, Savings Rate, and Investment Allocation Readiness (`backend/app/services/financial_health_service.py`). *Insurance coverage tracking is `[Missing]`.*

### Wealth & Investments
- **Supported asset classes:** `[Partial]` — DB `Asset` model (`backend/app/models/finance.py:63-99`) and `holding_fields.py` include rich fields for Indian assets (`isin`, `scheme_code`, `symbol`, `units`, `maturity_date`, `tenure_months`, `installment_amount`, `installment_day`, `payout_type`, `folio`, `weight_grams`, `purity`, `tier`, `annual_contribution`, `maturity_year`, `lock_in_end`, `city`, `counterparty`, `employee_share`, `employer_share`) supporting stocks, MFs, FD/RD, EPF/PPF, NPS (tier), gold/silver (weight + purity), real estate (city), and loans given (counterparty). However, frontend `AssetCategory` union in `src/types.ts` only lists `equity | mutual_fund | debt | fd | gold | epf_ppf | real_estate | cash` (no dedicated `crypto`, `sgb`, or `ssy` UI categories).
- **Trade history (buy/sell/dividend/realized gain):** `[Missing]` — No trade/lot ledger or realized-gain/dividend engine exists in `backend/app/models/finance.py` or `backend/app/api/v1/portfolio.py` (holdings are tracked as current positions with `units`/`invested_value`/`current_value`).
- **Live / automated price feeds:** `[Missing]` — No `yfinance`, `mfapi`, `AMFI`, `NSE/BSE`, or `CoinGecko` fetcher exists in `backend/app/`. Valuations are manual or statement-imported.
- **Multi-broker grouping:** `[Partial]` — Assets link to `held_in_account_id` (broker accounts like Zerodha/Groww), enabling account-level linkage (`backend/app/models/finance.py:75`).

### Allocation & Rebalancing
- **Target vs actual allocation:** `[Partial]` — Actual allocation pie charts exist on Overview/Assets (`src/pages/OverviewPage.tsx`, `src/pages/AssetsPage.tsx`) and there is an allocation calculator (`CalculatorWorkbench.tsx`), but no persisted target-allocation model or drift view.
- **Sub-targets:** `[Missing]` — Not implemented.
- **Geography / currency lens:** `[Missing]` — Portfolio aggregation filters to `INR` reporting currency (`backend/app/services/user_financial_metrics.py:51-53`).
- **Rebalancing suggestions:** `[Missing]` — Only referenced in learning trivia (`backend/app/data/trivia_questions.py`), no rebalancing engine exists.
- **Exclude-from-allocation flags:** `[Missing]` — No flag on `Asset` model (`backend/app/models/finance.py`).

### Cashflow, Accounts & Budgets
- **Bank / wallet / CC accounts:** `[Shipped]` — `Account` model supports `bank`, `credit_card`, `cash`, `wallet`, `broker`, `other` (`backend/app/models/finance.py:14`, `backend/app/api/v1/accounts.py`).
- **Unified income/expense/transfer ledger:** `[Shipped]` — Double-entry/transfer-aware `Transaction` model with `transaction_nature`, `transfer_group_id`, `idempotency_key`, and `dedupe_hash` (`backend/app/models/finance.py:27-61`, `backend/app/api/v1/ledger.py`).
- **CC bill payment handling:** `[Shipped]` — Account-type-aware pairing detects `cash_bank <-> credit_card` bill payments as transfers rather than double-counted expenses (`backend/app/services/ingestion/special_transfer.py`).
- **Recurring templates (auto-EMI / auto-SIP linking):** `[Partial]` — `RecurringEntry` CRUD exists (`backend/app/models/finance.py:150`, `src/types.ts`), but no automated execution job or auto-EMI/auto-SIP linkage to loans/holdings is wired.
- **Monthly budgets & overspend alerts:** `[Shipped]` — `Budget` model supports main categories, subcategories (`Main - Sub`), and 50/30/20 buckets (`needs`/`wants`/`savings`) (`backend/app/models/finance.py:140`, `backend/app/core/entitlements.py`, `src/pages/BudgetPage.tsx`).
- **Custom categories & auto-categorization rules:** `[Shipped]` — `CustomCategory`, `TaxonomyOverride`, `ImportCategorizationRule`, `ImportMerchantRule`, trusted merchant lexicon, and optional Jev AI classification (`backend/app/models/finance.py`, `backend/app/models/import_intelligence.py`, `backend/app/services/ingestion/`).
- **Exclude-from-reports:** `[Shipped]` — `BudgetRule` / `ExemptRule` supports `exclude_budget`, `exclude_reports`, and `ignore_import` (`backend/app/models/finance.py:187`, `src/types.ts`).

### Loans & Liabilities
- **Loan types:** `[Shipped]` — `Liability` supports `home_loan`, `car_loan`, `personal_loan`, `credit_card`, `education_loan`, `other` plus lender, loan account masking, credit limit, billing/due day (`backend/app/models/finance.py:101-125`).
- **EMI auto-tracking (principal/interest split):** `[Missing]` — EMI amount and tenure are stored, but there is no automatic monthly EMI posting or principal/interest split ledger engine.
- **Amortization schedule:** `[Partial]` — Used inside the calculator (`CalculatorWorkbench.tsx` / `computeEMI`), not generated per stored loan.
- **Prepayment / what-if simulator:** `[Missing]` — Mentioned only as a tip string in `engagement/constants.py`; no simulator exists.
- **Closed loans:** `[Missing]` — No closed/archived status workflow on `Liability` model.

### Goals
- **Goal tracking:** `[Shipped]` — Full CRUD with target amount, current amount, target year, inflation rate, and monthly SIP (`backend/app/models/finance.py:126`, `src/pages/GoalsFirePage.tsx`).
- **Asset/account linking:** `[Partial]` — Frontend `Goal` type includes `linkedAssetCategory` (`src/types.ts:213`), but backend `Goal` DB model has no FK to `assets` or `accounts` (`backend/app/models/finance.py:126-138`).
- **Inflation adjustment:** `[Shipped]` — `inflation_rate` column defaults to `6.00%` on `Goal` model (`backend/app/models/finance.py:135`).
- **Step-up SIP projections:** `[Partial]` — Implemented in calculators (`CalculatorWorkbench.tsx`, `public_calculators.py:54`), not stored on individual `Goal` rows.

### Imports & Exports
- **Supported file parsers & institutions:** `[Shipped]` — Multi-format parser supporting CSV, TSV, TXT, XLSX (`openpyxl`), legacy XLS (`xlrd`), and PDF (`pdfplumber` + Tesseract/Gemini OCR fallback) (`backend/app/services/ingestion/tabular_extract.py`). Dedicated institution column adapters exist for **HDFC**, **ICICI**, and **SBI** (`backend/app/services/ingestion/institution_column_adapters.py`), plus broker/transfer keyword heuristics for **Zerodha, Groww, Upstox, Angel One, ICICI Direct** (`backend/app/services/ingestion/transaction_nature.py`, `special_transfer.py`).
- **CAS import:** `[Missing]` — No CAMS/KFintech CAS PDF parser is present.
- **Duplicate detection:** `[Shipped]` — `dedupe_hash` and partial unique `idempotency_key` index on `Transaction`, plus `duplicate_review` notifications (`backend/app/models/finance.py:34, 56, 204`).
- **Full CSV/JSON export & round-trip re-import:** `[Partial]` — Streaming JSON export exists at `GET /api/v1/account/export` (`backend/app/api/v1/account_data.py`), gated by monthly quota; no round-trip JSON backup restore/re-import endpoint exists.

### Multi-Currency & Multi-Profile
- **Number of currencies:** `[Partial]` — Ingestion detects 9 ISO codes (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, `JPY`) (`backend/app/services/ingestion/document_normalizer.py:204`), and models store a `currency` column, but reporting metrics filter strictly to `INR` (`backend/app/services/user_financial_metrics.py:51-53`).
- **FX rate updates:** `[Missing]` — No live FX conversion/rate-feed service exists.
- **Family / business profiles & shared access / roles:** `[Missing]` — Single-user tenant isolation (`user_id` RLS) plus `admin` system role only. No household/family profiles or RBAC sharing.

### Calculators & Public Tools
- **Built-in & public calculators:** `[Shipped]` — 10 calculators available both in-app (`/app/calculators`) and publicly (`/tools/*`) backed by `backend/app/api/v1/public_calculators.py`:
  1. FIRE Calculator (`fire-calculator`)
  2. SIP Calculator (`sip-calculator`)
  3. Step-Up SIP Calculator (`step-up-sip-calculator`)
  4. Financial Health Check (`financial-health-check`)
  5. Goal Calculator (`goal-calculator`)
  6. EMI Calculator (`emi-calculator`)
  7. Net Worth Calculator (`net-worth-calculator`)
  8. Emergency Fund Calculator (`emergency-fund-calculator`)
  9. Asset Allocation Calculator (`asset-allocation-calculator`)
  10. Retirement Calculator (`retirement-calculator`)

### AI, API & Integrations
- **Public REST API / API keys:** `[Missing]` — Internal `/api/v1/*` API only; no user-issuable API keys or developer portal.
- **MCP server:** `[Missing]` — Not present.
- **LLM / Chatbot integrations:** `[Shipped]` — **Arthur AI** approval-gated financial assistant powered by **Gemini** (`google-genai`) / **Groq** (`GROQ_MODEL`), plus **Jev System One** for AI-assisted statement import intelligence (`backend/app/core/config.py`, `backend/app/api/v1/ai_advisor.py`, `src/pages/ArthurPage.tsx`).
- **Webhooks:** `[Partial]` — Inbound Razorpay webhook only (`backend/app/api/v1/billing.py`); no outbound user webhooks.
- **Account Aggregator (AA):** `[Planned]` — DB models (`AAConsentHandle`, `AADataSession`, `AATransactionProvenance`) and sandbox routes exist, hard-disabled in production (`AA_ENABLED=false`, `backend/app/core/config.py:102-104`).
- **Mobile app / widgets / push notifications:** `[Partial]` — Web PWA manifest exists, but no native mobile app, OS widgets, or Web Push/FCM/APNs delivery. Notifications are in-app + SMTP email daily reminders (`backend/app/api/v1/notifications.py`, `backend/app/services/daily_activity_reminder_service.py`).

---

## 4. PocketFi Unique Differentiators (Beyond FinBoom)

- **Arthur AI (Approval-Gated Financial Assistant):** `[Shipped]` — Unlike plain chatbots, Arthur parses user requests into structured, human-approved mutations (`add_transaction`, `update_budget`, `create_goal`, `update_fire_sip`, `transaction_recategorize`, `transaction_update`) with audit logging (`ArthurAIAuditLog`) and undoable `ReversibleOperation` records (`backend/app/models/events.py`, `backend/app/models/operations.py`, `src/pages/ArthurPage.tsx`).
- **AI-Assisted Statement Ingestion Pipeline:** `[Shipped]` — Combines deterministic adapters, OCR fallback (Tesseract / Gemini), transfer pairing, merchant/category learning from user corrections, and optional Jev System One batch classification (`backend/app/services/ingestion/`).
- **SMS Transaction Parser:** `[Shipped]` — Quick-add modal and `/api/v1/parser/sms` endpoint extract transaction drafts from pasted bank SMS alerts (`src/components/TransactionModal.tsx`, `src/services/api/endpoints.ts`).
- **Gamified Engagement & Earned Unlocks:** `[Shipped]` — Daily 30–90s habit quests, streaks, XP ledger, weekly recaps, and progression that unlocks free-tier extras (extra CSV imports at Level 3/5, weekly Monte Carlo FIRE run at Level 8, extra goal slots via credit cycles) (`backend/app/models/engagement.py`, `backend/app/core/entitlements.py`).
- **Learning Academy & Public SEO Hub:** `[Shipped]` — Interactive lessons, trivia quizzes (`backend/app/data/trivia_questions.py`), progress tracking (`/app/learning`), plus public `/learn/*` and `/tools/*` content pages (`src/pages/PublicContentPages.tsx`).
- **Multi-Tenant SaaS Admin & Billing Ops:** `[Shipped]` — Full admin console (`/app/admin`), per-user pricing overrides, Razorpay lifecycle webhooks, DPDP erasure service, Postgres RLS across 35 tables, and offline write queue (`src/pages/AdminPage.tsx`, `backend/app/services/billing_pricing_service.py`, `backend/app/services/erasure_service.py`).
- **Routine OS / General Life-Habit Tracker:** `[Missing]` — PocketFi focuses strictly on *financial* habit quests, not a separate Routine OS or general task/habit app.

---

## 5. Known Gaps, Tech Debt & Launch Readiness

- **Recently resolved vs. older audit (`pocketfi/PRODUCTION_READINESS_AUDIT.md`):**
  - `profiles.monthly_take_home` migrated to `Numeric` (`backend/alembic/versions/20261213_0029_profile_take_home_numeric.py`).
  - `profiles.email` unique constraint and Postgres RLS enabled (`20261231_0030`, `20261231_0031`).
  - Streaming JSON export implemented (`backend/app/api/v1/account_data.py`).
  - Ledger double-entry and billing entitlement unit tests added (`backend/tests/test_ledger_double_entry.py`, `backend/tests/test_billing_entitlements.py`).
  - Shared `httpx` retry/circuit breaker helper added (`backend/app/core/http_client.py`), plus Docker `stop_grace_period` and memory/CPU limits (`pocketfi/docker-compose.yml`).
- **Remaining launch/feature gaps:**
  - **No live market/FX price feeds or trade-lot ledger:** Holdings cannot auto-sync NAV/prices or compute realized capital gains/dividends.
  - **No CAS (CAMS/KFintech) parser:** Only CSV/XLS/XLSX/PDF bank/broker statements are supported; dedicated institution adapters are limited to HDFC, ICICI, and SBI.
  - **Account Aggregator is sandbox-only:** Explicitly disabled in production (`AA_ENABLED=false`) with no live FIU TSP wired (`backend/app/core/config.py:102-104`).
  - **No service worker:** PWA manifest is installable, but offline asset caching/background sync via SW is absent.
  - **INR-only reporting:** Multi-currency values are parsed on import but excluded from INR portfolio totals (`backend/app/services/user_financial_metrics.py:51-53`).
  - **Dual repo copy drift:** Maintaining both root (`src/`, `backend/`) and nested `pocketfi/` directories creates drift risk for deploy/CI configs vs. active app code.
