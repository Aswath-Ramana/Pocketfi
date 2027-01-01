# PocketFi Phase 0–5 Roadmap Build Contracts

Authoritative shared contract for parallel subagents executing Phases 0–5.
All subagents MUST obey these schemas, routes, TypeScript interfaces, and file-ownership boundaries.

## Non-Negotiable Invariants
- Keep existing stack: React 19 + Vite 8 + Tailwind v4 + FastAPI + SQLAlchemy 2.0 + Alembic + PostgreSQL 16 + Redis + Clerk + Razorpay + GCP/Caddy.
- `AA_ENABLED` stays `false` (no live Account Aggregator).
- All monetary columns and calculations use `Numeric(15, 2)` / `Decimal`, never binary `float`.
- Every new tenant-scoped table MUST enable PostgreSQL RLS (`user_id = current_setting('app.current_user_id', true)`).
- Every Alembic migration MUST have a working `downgrade()` and be mirrored in `db/schema.sql`.
- LLMs (Arthur) NEVER perform authoritative financial math; numbers always come from tested backend services.
- Asset price fetches NEVER overwrite a last-known-good price with `0` or `NULL`.
- Do NOT build: 26+ broker parsers, 50-currency FX, native Android/iOS apps, brokerage trade execution, social features, trade-lot history, or family-profile migrations.

---

## Current Baseline (Pre-Flight Verified)
- Root `/Users/aswath/Downloads/pocketfi_g`: **not a git repo**. Active Vite React 19 app (`src/`), FastAPI backend (`backend/`, 2 Alembic migrations ahead of `pocketfi/backend/`), `db/` (identical to `pocketfi/db/`), `e2e/`.
- Nested `pocketfi/`: **git repo** (`main` tracking `origin/main`) with Docker Compose, Caddyfiles, `.github/workflows/`, `scripts/deploy-*.sh`, `scripts/rollback.sh`, and `frontend/` (React 18 legacy copy).
- Alembic head in root `backend/alembic/versions/`: `20261231_0031` (`20261231_0031_postgres_rls.py`).

---

## Planned Linear Alembic Migration Chain
*(Consolidated at Wave 1 Integration Barrier / Wave 2; every new table gets RLS + `downgrade()` + `db/schema.sql` mirror.)*

| Rev | Filename | Wave | Owner | Purpose |
|-----|----------|------|-------|---------|
| `0032` | `20270101_0032_founder_lifetime_caps.py` | W0 | Platform | Add `seat_cap`, `seats_claimed`, `monthly_ai_credits` to `billing_pricing_config` (non-breaking nullable/defaulted columns) |
| `0033` | `20270102_0033_asset_pricing_fields.py` | W1 | Pricing | Add `price_source`, `priced_at`, `price_status` (`fresh\|stale\|manual`), `last_valid_price` (`Numeric(15,4)`) on `assets` + `asset_price_cache` table (global, non-tenant) |
| `0034` | `20270102_0034_net_worth_snapshot_breakdown.py` | W1 | Snapshots | Extend `net_worth_snapshots` with `cash_bank`, `investments`, `real_estate`, `loan_balances`, `net_contributions`, `market_movement`, `allocation_json`, `snapshot_type` (`daily\|month_end\|manual`) |
| `0035` | `20270102_0035_import_batches_history.py` | W1 | Ingestion | Add `import_batches` (RLS) with `parser_name`, `period_start`, `period_end`, `file_hash`, `row_count`, `status` (`preview\|committed\|rolled_back`), linked via nullable `transactions.import_batch_id` / `assets.import_batch_id` |
| `0036` | `20270103_0036_goal_asset_allocations_and_targets.py` | W2 | Planning | Add `goal_asset_allocations` (RLS, FK `goals.id`, FK `assets.id`, `allocation_pct Numeric(5,2)` check `0 < pct <= 100`) and `allocation_targets` (RLS, `asset_class`, `target_pct Numeric(5,2)`) |
| `0037` | `20270103_0037_mcp_api_keys_and_logs.py` | W2 | MCP | Add `mcp_api_keys` (RLS, `key_prefix`, `key_hash`, `scopes`, `revoked_at`, `last_used_at`) and `mcp_access_logs` (RLS, `key_id`, `tool_name`, `status_code`, `created_at`) |
| `0038` | `20270103_0038_app_pin_and_insurance_profile.py` | W2 | Mobile-Trust | Add `app_pin_hash`, `app_pin_enabled`, `term_cover_amount Numeric(15,2)`, `health_cover_amount Numeric(15,2)` on `profiles` |

---

## API Route Contracts

### Wave 1 — Pricing (`backend/app/api/v1/pricing.py`)
- `GET /api/v1/pricing/assets` — returns current asset price statuses (`id`, `symbol`/`isin`/`scheme_code`, `price`, `source`, `currency`, `priced_at`, `price_status`).
- `POST /api/v1/pricing/refresh` — triggers user-scoped manual refresh of eligible holdings; returns `{ updated, stale, failed, errors }`.

### Wave 1 — Snapshots (`backend/app/api/v1/snapshots.py`)
- `GET /api/v1/snapshots?limit=90` — returns chronological `NetWorthSnapshot` series with breakdown + `net_contributions` vs `market_movement`.
- `GET /api/v1/snapshots/deltas` — returns MoM and YoY deltas separating contributions from market movement.
- `POST /api/v1/snapshots/capture` — captures an immediate manual snapshot for the authenticated user.

### Wave 1 — Ingestion (existing `backend/app/api/v1/parser.py`)
- Extend `/api/v1/parser/file-preview` to auto-select deterministic parsers: `mfc_cas_pdf`, `zerodha`, `groww`, `finboom_csv` before falling back to generic/Jev AI/OCR.
- Include `parser_name`, `period_start`, `period_end`, `duplicate_count`, and `import_batch_id` in preview response.
- `POST /api/v1/parser/batches/{batch_id}/rollback` — rolls back a committed import batch transactionally.
- `GET /api/v1/parser/batches` — lists import history for the user.

### Wave 2 — Planning (`backend/app/api/v1/planning.py`)
- `GET/PUT /api/v1/goals/{goal_id}/allocations` — link/unlink assets with server-side `sum(allocation_pct) <= 100` constraint per asset across all user goals.
- `GET/PUT /api/v1/planning/allocation-targets` — persisted target allocation percentages + drift & concentration warnings.
- `POST /api/v1/planning/loan-prepayment` — stateless deterministic simulator comparing normal vs one-time prepayment vs extra monthly vs early closure (tenure vs EMI reduction, interest saved, foreclosure fee).
- `POST /api/v1/fire/monte-carlo` (extend existing `fire.py`) — support `use_live_data: bool` to pull live portfolio, monthly contributions, liabilities, and allocation with versioned inputs.

### Wave 2 — Arthur AI (existing `backend/app/api/v1/ai_advisor.py`)
- Enforce deterministic pipeline: intent -> context -> deterministic backend service -> validated numeric facts -> LLM narrative -> policy check -> proposal/approval -> `ArthurAIAuditLog` + `ReversibleOperation`.
- `GET /api/v1/ai/review?period=daily|weekly|monthly` — structured financial review summary built from deterministic services.

### Wave 2 — Read-Only Remote MCP Server (`backend/app/api/mcp/`)
- `POST /api/mcp` — JSON-RPC / MCP endpoint authenticated via `Authorization: Bearer pf_...` (SHA-256 hashed in DB, scoped read-only, rate-limited, logged).
- Tools (read-only v1): `get_net_worth`, `get_portfolio_summary`, `get_liabilities`, `get_cashflow_summary`, `get_goal_progress`, `get_fire_projection`.
- `GET/POST /api/v1/integrations/api-keys`, `DELETE /api/v1/integrations/api-keys/{id}` — manage personal MCP keys (plaintext returned once on create).

### Wave 2 — Mobile Trust & Health (existing `auth/`, `engagement.py`, `dashboard.py`)
- `POST /api/v1/auth/pin/setup`, `POST /api/v1/auth/pin/verify`, `DELETE /api/v1/auth/pin` — 4-digit app lock PIN (PBKDF2/Argon2 hashed, never plaintext).
- Extend `financial_health_service.py` with `insurance_adequacy` dimension (term cover vs 10–15x annual income / liabilities; health cover floor).

---

## Shared TypeScript Interfaces (`src/types.ts`)
- Expand `AssetCategory`:
  `'equity' | 'mutual_fund' | 'debt' | 'fd' | 'gold' | 'sgb' | 'epf_ppf' | 'ssy' | 'real_estate' | 'crypto' | 'cash'`
- Extend `AssetHolding`:
  `priceSource?: string; pricedAt?: string; priceStatus?: 'fresh' | 'stale' | 'manual';`
- Add `NetWorthSnapshotPoint`, `QuickFixItem`, `OnboardingChecklistStep`, `GoalAssetAllocation`, `AllocationTarget`, `LoanPrepaymentResult`, `McpApiKeyRecord`.

---

## Strict File Ownership Boundaries

| Subagent | Exclusive Write Ownership |
|----------|--------------------------|
| Wave 0: `Subagent-Platform` | `backend/app/services/billing_service.py`, `backend/app/core/entitlements.py`, `scripts/backup_pg_encrypted.sh`, `scripts/verify_backup_restore.sh`, `backend/alembic/versions/20270101_0032_*`, `pocketfi/docker-compose.yml` (only if needed) |
| Wave 1: `Subagent-Pricing` | `backend/app/services/pricing/`, `backend/app/api/v1/pricing.py`, `backend/tests/test_pricing_service.py`, `backend/alembic/versions/20270102_0033_*` |
| Wave 1: `Subagent-Snapshots` | `backend/app/services/snapshots/`, `backend/app/api/v1/snapshots.py`, `backend/tests/test_snapshots_service.py`, `backend/alembic/versions/20270102_0034_*` |
| Wave 1: `Subagent-Ingestion` | `backend/app/services/ingestion/`, `backend/app/api/v1/parser.py`, `backend/tests/ingestion/`, `backend/alembic/versions/20270102_0035_*` |
| Wave 1: `Subagent-Frontend-UX` | `src/types.ts`, `src/pages/OverviewPage.tsx`, `src/pages/AssetsPage.tsx`, `src/components/TransactionModal.tsx`, `src/pages/HelpCenterPage.tsx`, `src/utils/format.ts` |
| Wave 2: `Subagent-Arthur-AI` | `backend/app/services/arthur/`, `backend/app/api/v1/ai_advisor.py`, `src/pages/ArthurPage.tsx`, `backend/tests/test_arthur_evals.py` |
| Wave 2: `Subagent-Planning` | `backend/app/services/financial_engine/`, `backend/app/api/v1/planning.py`, `backend/app/api/v1/goals.py`, `backend/app/api/v1/fire.py`, `src/pages/GoalsFirePage.tsx`, `backend/tests/test_planning_engine.py`, `backend/alembic/versions/20270103_0036_*` |
| Wave 2: `Subagent-MCP` | `backend/app/api/mcp/`, `backend/app/api/v1/integrations.py`, `src/pages/SettingsPage.tsx` (Integrations tab), `backend/tests/test_mcp_server.py`, `backend/alembic/versions/20270103_0037_*` |
| Wave 2: `Subagent-Mobile-Trust` | `public/sw.js` (or `vite-plugin-pwa`), `src/services/offlineQueue.ts`, `src/components/PinLockModal.tsx`, `backend/app/services/financial_health_service.py`, `backend/app/services/engagement/`, `backend/tests/test_mobile_trust.py`, `backend/alembic/versions/20270103_0038_*` |
| Wave 3: `Subagent-QA` | Verification & reporting only (no feature edits) |

*Note: Shared registration files (`backend/main.py`, `backend/app/models/__init__.py`, `backend/worker.py`, `db/schema.sql`, `src/App.tsx`) are updated at the Orchestrator integration barrier between waves to guarantee zero merge conflicts.*
