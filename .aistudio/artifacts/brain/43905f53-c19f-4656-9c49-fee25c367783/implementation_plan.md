# PocketFi — Personal Finance, Portfolio & FIRE Planner

A complete, responsive frontend web application for personal finance, budgeting, portfolio tracking, statement importing, financial calculators, and Monte Carlo FIRE planning—built with Indian Rupee (₹ / L / Cr) formatting, local browser persistence, and a Swiss-ledger interface supporting Light, Dark, and System modes plus Cozy/Compact density.

### User Review & Critical Decisions

> [!IMPORTANT] All key design and product choices were confirmed during discovery and are locked into this plan:

- **Visual Direction (Confirmed):** Crisp Swiss ledger aesthetic—clean monochrome surfaces (`#FFFFFF` / `#09090B`), hairline borders, tabular numerals, and a restrained emerald accent (`#059669` / `#10B981`) for primary actions, active states, and positive cash flow.
- **Arthur AI Assistant (Confirmed):** Simulated intelligent assistant running entirely client-side with realistic Indian personal finance responses and interactive **Proposal Review Cards** (explicit **Approve** / **Reject** buttons so the AI never mutates financial state directly).
- **Initial View & Quick Switcher (Confirmed):** Opens directly into a richly populated Overview (`/app/overview`) with a subtle view/state switcher accessible from the profile menu and command palette to preview Empty State / Onboarding Hero, Login / Signup, Onboarding Wizard, Billing Result pages (Success / Failure / Pending), and Admin mode.
- **Persistence Strategy (Confirmed):** All edits across transactions, budgets, goals, holdings, liabilities, accounts, recurring entries, categories, exempt rules, Arthur chat history, and settings persist automatically in `localStorage` with a one-click "Reset Demo Data" control.

---

### 1. Overview & Core Concept

- **What It Does:** PocketFi unifies daily expense tracking, envelope budgeting, net-worth accounting (assets, liabilities, and accounts), financial goal planning, Monte Carlo FIRE simulations, CSV statement importing, 10 interactive financial calculators, a structured learning academy, and an approval-gated assistant (Arthur) inside a single, fast web workspace.
- **Target Audience / Persona:** Salaried professionals, founders, and households in India managing multi-account cash flows, mutual fund SIPs, EPF/PPF/FD balances, loans/EMIs, and long-term financial independence goals in INR.
- **Key Value:** Zero clutter, strict tabular alignment for rapid financial scanning, instant client-side state updates across every chart and KPI, and transparent AI workflows where every suggested mutation requires explicit user approval.

---

### 2. User Experience & Visual Design

#### Key User Flows & Page Architecture

- **Navigation Shell:**
  - **Desktop:** Fixed, full-height collapsible sidebar (`248px` expanded, `68px` collapsed) grouped into **Overview** (Overview), **My Money** (Accounts, Transactions, Budget), **Plan** (Portfolio, Goals), **Intelligence** (Arthur), **Learn** (Learning), and footer links (**Feedback**, **Settings**, and admin-only **Admin**). Single scrollable main content area beside the sidebar with zero nested page scrollbars.
  - **Top Bar:** Single-row chrome with sidebar collapse toggle, contextual page title, global search / Command Palette trigger (`Cmd/Ctrl + K`), daily check-in popover, notifications popover, and profile menu (including sign out and quick view switchers for Login/Signup, Onboarding, Empty State, Billing Results, and Admin toggle).
  - **Mobile:** Sticky bottom bar with 5 touch-friendly slots (**Overview · Ledger · Add `+` sheet · FIRE · More** grid sheet exposing Assets & Liabilities, Budgets & Envelopes, Accounts, Goals & FIRE, Arthur AI, Calculators, Academy, Statement Import, Feedback, Settings, and Admin). Horizontal chip bars replace side sub-navigation rails on mobile. Combined fixed/sticky chrome stays compact to respect mobile thumb-zone ergonomics.
- **Core Pages & Interactive Capabilities:**
  1. **Overview (`/app/overview`):** Time range selector (`1M`, `3M`, `6M`, `1Y`, `ALL`, plus custom period); 4 KPI cards (Net Worth, Monthly Income, Monthly Expenses, Savings Rate / Net Cash Flow with period delta); Income vs. Expenses composed chart (bars + net cash flow line with period totals `in`, `out`, `net`); Spending by Category stacked area chart; interactive Category Spending Donut (click slice or legend item to highlight and inspect center total); Wealth Summary (assets vs. liabilities); Goals Progress summary; Decision Support / Arthur Insights strip (`#insights`); Engagement hub (daily quest & weekly recap cards); plus a full Onboarding Hero / empty state when toggled or when no records exist.
  2. **Portfolio & Accounts (`/app/assets`):** Three tabs—**Assets (`#assets`)** grouped by category (equity, mutual funds, debt, FD, gold, EPF/PPF, real estate, cash) with allocation chart, holding snapshot drawer, and add/edit/delete modal; **Liabilities (`#liabilities`)** for loans/credit cards/EMIs showing outstanding balance, interest rate, tenure, and CRUD modal; **Accounts (`#accounts`)** for bank, wallet, credit card, and investment accounts with current balances, reconciliation/resolution controls, and CRUD modal.
  3. **Transactions / Ledger (`/app/ledger`):** Sub-tabs (`All · Income · Expense · Transfer · Charts`), live search, period filter popover, category picker, account picker, Import shortcut, `Add Transaction` modal (Expense/Income/Transfer), **SMS Parser modal** (paste Indian bank/UPI SMS text to extract draft transaction fields before saving), desktop table / mobile stacked cards, edit/delete confirmation dialog, and a `Charts` sub-tab showing cash-flow and category breakdowns.
  4. **Budget (`/app/budget`):** 50/30/20 allocation bar (Needs / Wants / Savings), monthly summary (budgeted vs. spent vs. remaining), interactive category envelope rows with progress indicators, and add/edit/delete budget category modal.
  5. **Goals & FIRE Planner (`/app/goals` & `/app/fire`):** `Goals` tab with target amount, current saved, target date, funded %, auto-computed required monthly SIP, and CRUD modal. `FIRE Planner` tab featuring a real client-side Monte Carlo simulation over household inputs (current age, retirement age, monthly expenses, corpus, monthly SIP, expected return, inflation, volatility, simulation count), on-time success rate and post-retirement survival % KPIs, Conservative / Most Likely / Optimistic fan chart, expandable outcome breakdown cards, and Investment Category Allocation panel.
  6. **Arthur AI Assistant (`/app/arthur`):** Daily quota meter, conversation history with quick prompt chips, structured responses, and interactive **Proposal Review Cards** (e.g., add transaction, adjust budget envelope, create/update goal, log SIP) featuring explicit **Approve** (applies mutation to live store with toast confirmation) and **Reject** buttons.
  7. **Statement Import (`/app/import`):** 7-step interactive wizard—(1) Intent selector (Transactions vs. Investments/Holdings), (2) CSV/statement dropzone (with sample CSV loader), (3) Column mapper, (4) Account resolution, (5) Processing progress indicator, (6) Review table with summary metrics, validation/error state handling, and holdings review cards, (7) Recent imports history log.
  8. **Calculators (`/app/calculators`):** 10 fully interactive calculators—FIRE, SIP, Step-Up SIP, Goal, EMI, Net Worth, Emergency Fund, Asset Allocation, Retirement, and Financial Health Check—each with sliders/numeric inputs, live result summary, and visual comparison charts.
  9. **Learning / Academy (`/app/learning`):** Structured Indian personal finance lessons and guides grouped by topic with readable lesson reader modal/panel and completion tracking saved to `localStorage`.
  10. **Settings (`/app/settings`):** Left rail on desktop / horizontal chip bar on mobile with 7 tabs: `Profile` (user details, currency/FX display preference, text size, notifications), `Privacy & Consent` (consent toggles, JSON/CSV data export, account/data erasure with confirmation, reset demo data), `PocketFi Pro` (paid view: `Overview · Subscription · Change Plan`; free view: `Overview · Plans & Promo` with toggle to preview both states), `Theme & Appearance` (`Light / Dark / System` mode and `Cozy Fit / Compact Fit` density), `Recurring Entries` (CRUD), `Categories` (custom income/expense/investment taxonomy CRUD), and `Exempt Rules` (pattern rules to exclude matching transactions).
  11. **Feedback (`/app/feedback`):** Category selector, message composer, optional attachment note, and submission confirmation log.
  12. **Admin (`/app/admin`, admin-only):** Dashboard overview and Billing management panel covering users, subscriptions, plans, and workspace metrics (with quick role toggle in the profile menu).
  13. **Auth, Onboarding & Billing Result Pages:** `Login` (`/app/login`) and `Signup` (`/app/signup` with required privacy & terms consents and SSO button mocks), multi-step **Onboarding Wizard** (profile, household facts, accounts, initial goals), and standalone **Billing Result** screens (`/app/billing/success`, `/app/billing/failure`, `/app/billing/pending`).

#### Visual Identity & Theme

- **Aesthetic Direction:** Crisp Swiss ledger—high contrast, disciplined hairline rules (`1px solid`), zero decorative clutter, zero thick left accent borders, zero static metadata pill boxes (tags/dates/categories rendered as clean unboxed text separated by `·`), and single-elevation flat cards.
- **Color Palette & Mood:**
  - *Light Mode:* Pure white canvas (`#FFFFFF`) and whisper-gray structural backdrop (`#F8F9FA`), hairline borders (`#E4E4E7`), charcoal ink (`#09090B`), muted secondary ink (`#52525B`).
  - *Dark Mode:* Obsidian canvas (`#09090B`), subtle elevated surface (`#111113`), hairline borders (`#27272A`), crisp off-white ink (`#F4F4F5`), muted secondary ink (`#A1A1AA`), configured via Tailwind v4 `@custom-variant dark` so `.dark` toggling works everywhere without contrast splits.
  - *Accent & Semantic Budget (10%):* Emerald (`#059669` light / `#10B981` dark) for active tabs, primary CTAs, and positive deltas; muted Amber (`#D97706`) for approaching budget limits; Crimson (`#DC2626`) for deficits, liabilities, and destructive actions—always paired with explicit text labels or signs (`+` / `−`).
- **Typography & Hierarchy:** Pair **`Plus Jakarta Sans`** for structural headings and navigation with **`DM Sans`** for crisp UI prose, and **`JetBrains Mono`** (`tabular-nums`) for all ₹ amounts, percentages, dates, and ledger columns so figures align vertically across every table and chart. Enforce single-line (`whitespace-nowrap`) buttons and nav links, and balanced headlines.
- **Interactive Feedback & Motion:** Fast `150ms–200ms` transitions on tab switches, modals, sheets, and drawers; toast notifications on CRUD actions, CSV imports, and Arthur proposal approvals; confirmation dialogs for all destructive actions; skeleton shimmer transition on heavy filter changes or statement import processing.

---

### 3. Key Product Decisions & Trade-Offs

- **Client-Side Hash Routing for `/app/*` URLs:**
  - *Chosen Approach:* Lightweight React router synchronized with `window.location.hash` / `history` paths supporting deep routes and anchors (`/app/overview`, `/app/assets#accounts`, `/app/ledger`, `/app/goals`, `/app/fire`, `/app/billing/success`, etc.).
  - *Why:* Zero external router dependency overhead while keeping direct link sharing, browser back/forward navigation, and anchor tabs working smoothly inside the preview iframe.
  - *Alternatives Considered:* Full server-side route handling (unnecessary for a pure frontend SPA).
- **Real Client-Side Recharts Visualizations + Deterministic Monte Carlo Engine:**
  - *Chosen Approach:* Install `recharts` for responsive Income/Expense composed charts, stacked area charts, interactive donuts, allocation bars, and FIRE fan charts, paired with a seeded Box-Muller Monte Carlo simulator running 100–2,000 paths in-browser in milliseconds.
  - *Why:* Gives smooth hover tooltips, click-to-select donut slices, and responsive resizing across desktop and mobile without brittle hand-rolled chart math.
  - *Alternatives Considered:* Static SVG mock charts (rejected because users expect interactive tooltips, filter updates, and live simulation curves).
- **Unified Normalized Store with `localStorage` Persistence:**
  - *Chosen Approach:* Single React context + reducer backed by `localStorage` with schema versioning and a "Reset Demo Data" action.
  - *Why:* Editing a transaction, approving an Arthur proposal, importing a CSV, or changing a budget immediately updates Overview KPIs, Donut charts, Budget envelopes, and Net Worth across every screen.
  - *Alternatives Considered:* Per-page isolated mock arrays (rejected because edits would feel disconnected).
- **Indian Currency Formatting Utility:**
  - *Chosen Approach:* Centralized `en-IN` formatter supporting compact abbreviations (`₹1.45 Cr`, `₹8.20 L`, `₹42.5K`), full grouped numbers (`₹1,45,00,000`), and optional privacy masking toggle.
  - *Why:* Ensures consistent financial formatting everywhere including tooltips, tables, KPIs, and calculators.

---

### 4. Technical Architecture & Data Strategy

#### Architecture & Component Diagram

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         PocketFi Root Shell                          │
│   Theme (Light/Dark/System) · Density (Cozy/Compact) · Text Scale    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
        ┌───────────────────────┴───────────────────────┐
        ▼                                               ▼
┌───────────────────────────────┐       ┌──────────────────────────────┐
│   Unified Financial Store     │       │   Router & View Switcher     │
│   (Context + localStorage)    │       │  (/app/* + #tab deep links)  │
│  • Transactions & Recurring   │       └──────────────┬───────────────┘
│  • Assets, Liabilities, Accts │                      │
│  • Budgets, Goals, FIRE Facts │      ┌───────────────┼───────────────┐
│  • Categories & Exempt Rules  │      ▼               ▼               ▼
│  • Arthur Chat & Proposals    │  App Shell      Auth / Wizard    Billing
│  • Profile, Plan, Admin Role  │  (Sidebar +     (/login, /signup Outcomes
└───────────────┬───────────────┘   Top Bar +     Onboarding)      (Success,
                │                   Mobile Bar)                    Failure,
                │                      │                           Pending)
                ▼                      ▼
┌──────────────────────────────────────────────────────────────────────┐
│                     Workspace Feature Modules                        │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────┐  │
│  │   Overview   │ │  Portfolio   │ │   Ledger &   │ │   Budget &  │  │
│  │ KPIs, Charts │ │ Assets/Liab/ │ │ SMS Parser & │ │  50/30/20   │  │
│  │ & Insights   │ │   Accounts   │ │    Charts    │ │  Envelopes  │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └─────────────┘  │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────┐  │
│  │ Goals & FIRE │ │  Arthur AI   │ │  Statement   │ │ Calculators │  │
│  │ Monte Carlo  │ │  Proposals   │ │ Import (7st) │ │ (10 Tools)  │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └─────────────┘  │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                  │
│  │   Academy    │ │   Settings   │ │  Feedback &  │                  │
│  │  & Lessons   │ │   (7 Tabs)   │ │ Admin Panel  │                  │
│  └──────────────┘ └──────────────┘ └──────────────┘                  │
└──────────────────────────────────────────────────────────────────────┘
                │
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  Global Overlays & Productivity                      │
│   Command Palette (Cmd+K) · Quick Add Sheet · CRUD Modals · Toasts   │
└──────────────────────────────────────────────────────────────────────┘
```

#### Data Model & State

- **Accounts:** Bank accounts, wallets, credit cards, and brokerage/demat accounts with institution, masked number, type, balance, and reconciliation status.
- **Transactions:** Dated entries (`income`, `expense`, `transfer`) referencing account(s), category, merchant/description, notes, recurring link, and exempt status.
- **Holdings (Assets) & Liabilities:** Asset items across 8 classes (equity, mutual funds, debt, FD, gold, EPF/PPF, real estate, cash) with invested value, current value, units, and snapshot history; liabilities with principal, outstanding balance, interest rate, EMI, and tenure.
- **Budgets & Goals:** Monthly envelope limits mapped to Needs / Wants / Savings buckets; goals with target amount, current corpus, target date, priority, and linked investment category.
- **Arthur Messages & Proposals:** Structured message thread where proposals carry a typed payload (e.g., create transaction, update budget limit, adjust SIP) and status (`pending`, `approved`, `rejected`).
- **Configuration & Admin:** Custom categories, recurring schedules, exempt rules, lesson progress, feedback submissions, billing plan status (`free` / `pro`), user role (`user` / `admin`), notification queue, and daily check-in streak.

#### Interactive Component & State Mapping

- **Filter & Aggregation Pipeline:** Time range selectors (`1M`–`ALL`), category/account filters, and live search recompute Overview KPIs, charts, Ledger rows, and Budget actuals immediately from the unified store.
- **CRUD & Destructive Guardrails:** Every modal validates required numeric/text inputs inline, saves to store + `localStorage`, emits a confirmation toast, and protects deletions / data erasure behind explicit confirmation dialogs.
- **Arthur Proposal Workflow:** Submitting a prompt generates a realistic simulated response and optional typed proposal cards; clicking **Approve** executes the corresponding store mutation and marks the card approved; clicking **Reject** marks it dismissed without altering financial data.
- **Statement Import Pipeline:** Selecting a file (or loading a built-in sample CSV) parses real CSV headers/rows, maps columns interactively, resolves accounts, simulates staged processing, validates rows (surfacing inline error states for bad entries), and commits approved rows directly into the Ledger or Assets store while appending to Recent Imports.
- **SMS Parser Modal:** Client-side regex extractor parses pasted Indian bank/UPI alerts (amount, merchant, debit/credit direction, date, card/account suffix) into a pre-filled editable transaction draft.
