# **PocketFi: 6-month product and business roadmap**

## **The objective: make PocketFi a stronger product, not a FinBoom clone**

My recommendation is to build PocketFi into **India's AI-powered personal wealth, cashflow and FIRE copilot**.

FinBoom's advantage is its established user base, broad asset coverage, live pricing, bank and broker integrations, and distribution. PocketFi should not try to beat it by copying every feature.

Instead, PocketFi should win through a more useful end-to-end experience:

1. **Know your money:** consolidate bank, investment, loan and asset information.
2. **Understand your money:** explain cashflow, spending, liabilities, investment allocation and financial health.
3. **Plan your money:** connect goals, investments, debt and retirement into one financial plan.
4. **Act on your money:** use Arthur AI to recommend and prepare actions, with user approval.
5. **Build better habits:** turn financial planning into repeatable daily and monthly behaviours.

The strategic difference should be:

- FinBoom: broad personal finance tracking and investment management.
- PocketFi: an intelligent financial decision and action platform.

This roadmap uses the uploaded FinBoom–PocketFi assessment as its baseline. Its reported gaps and priorities are the starting point, not independently reverified production measurements.&#x20;

dual_application_intelligence_strategic_assessment_finboom_vs_pocketfi.html



## **1. What PocketFi should become**

# **PocketFi**

## **Your AI Wealth & FIRE Copilot**

One workspace to understand, manage and improve your financial life.

**Money overview**

Net worth, cashflow, assets and liabilities

**Arthur AI**

Financial insights, explanations and actions

**Wealth planning**

Goals, allocation and investment tracking

**FIRE planning**

Retirement projections and financial milestones

**Smart ingestion**

Statements, CAS, broker files and SMS

**Financial habits**

Quests, reminders and monthly reviews

### **The product's six pillars**

| Pillar                   | What it must deliver                                  |
| ------------------------ | ----------------------------------------------------- |
| Financial visibility     | Accurate net worth, assets, liabilities and cashflow  |
| Data automation          | Imports, price updates and transaction categorisation |
| Financial intelligence   | Arthur AI insights and recommendations                |
| Wealth planning          | Allocation, goals, debt and investment planning       |
| FIRE and future planning | Retirement simulations and scenario comparisons       |
| Retention and trust      | Habits, privacy, auditability and reliable support    |

The most important product principle: **every major feature should connect to a user's actual financial data.** Avoid standalone calculators that never connect to their portfolio, goals or liabilities.

## **2. Priority order: what to build first**

The report identifies live pricing, CAS/broker imports, automated snapshots and MCP as high-value opportunities. I would adjust the implementation sequence slightly: make the core financial data reliable before expanding AI integrations.

Priority classification for the execution plan

- **P0:** Must fix before public paid launch.
- **P1:** Core product improvements that drive activation and conversion.
- **P2:** Differentiation and retention.
- **P3:** Expansion after evidence of demand.

| Feature                           | Priority | Why                                          |
| --------------------------------- | -------- | -------------------------------------------- |
| Repository/deployment unification | P0       | Avoid deploying inconsistent code            |
| Production E2E verification       | P0       | Protect financial data and billing workflows |
| Live investment pricing           | P0       | Users need current portfolio values          |
| Automated net-worth snapshots     | P0       | Enables meaningful historical tracking       |
| CAS and key broker imports        | P0       | Reduces onboarding friction                  |
| Onboarding and data Quick Fixes   | P0       | Helps users reach their first useful result  |
| Arthur AI financial intelligence  | P1       | Primary differentiator                       |
| Financial goals linked to assets  | P1       | Makes planning meaningful                    |
| Allocation and portfolio insights | P1       | Creates recurring value                      |
| Loan prepayment simulator         | P1       | Strong practical Indian-market use case      |
| Remote MCP and scoped API keys    | P2       | Connects PocketFi to external AI agents      |
| PWA and PIN lock                  | P2       | Improves mobile usability and trust          |
| Trade-lot and realised P&L        | P3       | Supports advanced investors                  |
| Family profiles                   | P3       | Opens household use cases                    |
| Multi-currency                    | P3       | Expansion feature                            |
| Native Android/iOS                | Later    | Avoid premature platform costs               |

## **3. Detailed execution roadmap**

## **Six-month delivery plan**

1. **Month 1 — Reliability and launch readiness**

   Make PocketFi trustworthy, accurate and easy to start using.

   Launch foundation
2. **Month 2 — Wealth data automation**

   Live prices, imports, snapshots and portfolio completeness.
3. **Month 3 — AI financial intelligence**

   Make Arthur AI understand the user's complete financial picture.
4. **Month 4 — Planning and decision engine**

   Connect goals, allocation, loans and FIRE projections.
5. **Month 5 — Retention and ecosystem**

   Build financial habits, external AI connectivity and mobile experience.
6. **Month 6 — Scale and monetisation**

   Improve conversion, retention, performance and support using real usage data.

### **Phase 0 — Foundation and launch readiness**

**Timeline: Weeks 1–2**

Goal: remove technical and data-integrity risks before adding major features.

| Work item                | Implementation                                                                        | Acceptance criteria                             |
| ------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Repository consolidation | Resolve root vs `pocketfi/` directory drift; designate one canonical source           | One documented build and deployment path        |
| Production E2E           | Run the 36 production-only Playwright checks                                          | 36/36 pass                                      |
| Financial data integrity | Validate duplicate detection, double counting, rounding and reconciliation            | No known critical financial calculation defects |
| Asset quick fixes        | Fix missing asset categories and incorrect classification                             | SGB, SSY and crypto supported correctly in UI   |
| Deployment safety        | Add backup verification, migration checks and rollback procedure                      | Tested recovery procedure                       |
| Billing                  | Verify subscription activation, cancellation, renewal and webhook idempotency         | No duplicate subscription entitlements          |
| Support readiness        | Publish help guides for imports, privacy, billing, account deletion and common errors | Core support documentation published            |

**Important engineering work**

- Establish a canonical repository structure.
- Define staging and production environments clearly.
- Add migration safety checks.
- Ensure all financial amounts use appropriate decimal/numeric handling.
- Verify that user data isolation is enforced at both API and database levels.
- Add encrypted offsite PostgreSQL backups.
- Confirm background worker failure alerts and job retries.

**Deliverable:** a production-ready baseline, not a new feature release.

### **Phase 1 — Build a complete wealth data foundation**

**Timeline: Weeks 2–6**

This is the highest-priority product phase. PocketFi cannot become a good wealth copilot if the user's portfolio is incomplete or investment values are stale.

#### **1. Live investment price engine**

Implement a common market-data service rather than building independent price logic into every page.

| Asset           | Data requirement                                       |
| --------------- | ------------------------------------------------------ |
| Mutual funds    | AMFI NAV                                               |
| Indian equities | NSE/BSE market price                                   |
| Gold            | Gold price refresh                                     |
| SGB             | Gold-linked valuation with clearly stated assumptions  |
| Fixed deposits  | Principal and user-entered/current value               |
| EPF/PPF/SSY     | User-entered balance or supported statement updates    |
| Crypto          | Price provider integration, if supported and justified |

Implementation requirements:

- Create a common asset pricing interface.
- Store price, source, currency, timestamp and data status.
- Cache last-known valid prices.
- Display stale-price warnings.
- Prevent missing market data from silently becoming zero.
- Provide manual refresh.
- Add nightly scheduled refresh for supported assets.
- Add retry and circuit-breaker logic.
- Keep a history of valuations for snapshots.

**Acceptance criteria**

- More than 90% of supported equity and mutual fund holdings automatically priced nightly, as targeted in the assessment.
- Users can see the timestamp and source of valuations.
- Failed price updates do not overwrite valid previous values.
- Price refreshes are observable and recoverable.

#### **2. Automated net-worth snapshots**

Create a reliable historical record of financial position.

Snapshot data should include:

- Total assets.
- Total liabilities.
- Net worth.
- Cash and bank balances.
- Investments.
- Real estate and other assets.
- Loan balances.
- Asset allocation.
- Snapshot timestamp.

Add:

- Daily background snapshots.
- Manual snapshot option.
- Month-end snapshot.
- Historical net-worth graph.
- Month-on-month and year-on-year change.
- Explanation of changes by asset and liability category.

**Critical rule:** distinguish actual market movement from user-entered transactions and new contributions. Otherwise, users may mistake new investments for investment returns.

#### **3. CAS and broker import engine**

Do not build 26 institution-specific parsers immediately. Start with a focused coverage strategy.

**Recommended sequence**

1. MFCentral CAS statement.
2. Zerodha.
3. Groww.
4. FinBoom CSV migration.
5. Expand to other brokers based on beta-user demand.

Build the ingestion architecture with:

- File validation.
- Parser selection.
- Statement-period detection.
- Normalisation to common transaction and holding schemas.
- Duplicate detection.
- Preview before import.
- User confirmation.
- Import history and rollback.
- Error reporting for unsupported formats.

Use Jev AI/OCR for formats that cannot be handled reliably by deterministic parsers. Keep deterministic parsing as the preferred route where possible.

**Acceptance criteria**

- Portfolio onboarding target: less than three minutes for supported statements.
- At least 60% of beta users import five or more holdings in their first session.
- No duplicate holdings or transactions after repeated imports.
- Users can review imported information before committing it.

### **Phase 2 — Onboarding and first-value experience**

**Timeline: Weeks 4–8**

The objective is to get a new user to experience PocketFi's value in the first session.

Build a four-step onboarding checklist:

1. Add or import financial accounts.
2. Add investments and liabilities.
3. Review the net-worth summary.
4. Ask Arthur AI for a financial overview.

After each step, show the next useful action rather than sending users to a generic dashboard.

**Improve the first-time experience**

- Show sample data only in a clearly labelled demo mode.
- Explain which information is manually entered and which is imported.
- Detect duplicate investments and accounts.
- Show incomplete or stale financial information.
- Give users an option to correct the issue immediately.
- Provide a progress indicator.
- Make the first net-worth result understandable.

Add a "Quick Fixes" section:

- Duplicate investment detected.
- Missing investment price.
- Uncategorised transaction.
- Loan balance not updated.
- Asset not linked to a goal.
- Missing account information.

**Acceptance criteria**

- At least 50% of activated users complete the four-step checklist.
- Users can reach their first useful net-worth view in one session.
- Track onboarding abandonment by step.
- Measure the percentage of users who ask Arthur AI a question after onboarding.

### **Phase 3 — Make Arthur AI the main differentiator**

**Timeline: Months 2–3**

This is where PocketFi should become meaningfully better than a traditional tracking application.

Arthur AI should not simply be a chatbot sitting on top of the dashboard. It should understand the user's financial data and provide context-aware analysis.

**Arthur AI — five capability layers**

1. **Understand:** Retrieve the user's financial position, transactions, assets, liabilities and goals.
2. **Analyse:** Calculate trends, risks, changes and opportunities using deterministic financial services.
3. **Explain:** Describe what changed and why it matters in plain language.
4. **Recommend:** Suggest possible actions with assumptions, trade-offs and limitations.
5. **Execute safely:** Prepare permitted actions and request approval before modifying financial records.

#### **Arthur AI features to implement**

| Feature                 | Example user question                | Required capability                           |
| ----------------------- | ------------------------------------ | --------------------------------------------- |
| Financial overview      | "How healthy are my finances?"       | Analyse net worth, cashflow and debt          |
| Spending intelligence   | "Where did I spend more this month?" | Compare categorised transactions              |
| Investment intelligence | "How is my portfolio performing?"    | Portfolio values and performance calculations |
| Debt intelligence       | "Which loan should I close first?"   | Loan comparison and scenario calculation      |
| FIRE intelligence       | "Am I on track for FIRE?"            | Use actual assets, savings and assumptions    |
| Goal intelligence       | "Can I achieve my house goal?"       | Goal funding and projected shortfall          |
| Cashflow intelligence   | "How much can I invest monthly?"     | Income, spending and obligations              |
| Financial alerts        | "What needs my attention?"           | Detect unusual changes and missing data       |

#### **Architecture recommendation**

Do not let an LLM perform authoritative financial calculations itself.

Use this architecture:

User asks Arthur AIIntent and permission layerFinancial context retrievalDeterministic financialservicesValidated calculation resultsLLM explanation andrecommendationRisk and policy validationUser approvalBackend action executionAudit log and undo

**Engineering requirements**

- Read-only financial tools by default.
- Explicitly scoped write tools.
- User approval for financial record changes.
- Audit log for every mutation.
- Undo where the operation supports reversal.
- Clear distinction between facts, estimates and recommendations.
- No external money movement or brokerage execution.
- Versioned prompts and tool schemas.
- Evaluation datasets for calculation accuracy and hallucinations.
- Token budgets and model routing by task.

**Add these Arthur AI experiences**

1. Daily financial briefing.
2. Weekly spending review.
3. Monthly wealth review.
4. Portfolio change explanation.
5. Debt repayment scenario comparison.
6. FIRE progress summary.
7. Financial goal progress alerts.

**Acceptance criteria**

- Every numerical answer can be traced to a backend calculation or source record.
- No write operation occurs without the required approval.
- The assistant reports missing or stale data rather than inventing values.
- Measure answer correctness against a curated financial test set.

#### **Remote MCP integration**

After the core Arthur AI tools are stable, expose selected read-only PocketFi capabilities through a Remote MCP server.

Potential tools:

- Get net worth.
- Get portfolio summary.
- Get liabilities.
- Get cashflow summary.
- Get goal progress.
- Get FIRE projection.

Use scoped, revocable personal API keys, rate limits and access logs. Keep write access out of the initial MCP release.

The assessment suggests an MCP release within Days 15–30 and targets 15% of Pro users connecting an external AI assistant. I would treat that as an experiment rather than a launch dependency.

### **Phase 4 — Build the financial planning engine**

**Timeline: Months 3–4**

This phase turns PocketFi from a record-keeping application into a decision-support product.

#### **1. Goal-to-asset linking**

Every financial goal should have a proper database relationship to the assets or funding sources assigned to it.

Examples:

- Child education → mutual funds and savings.
- Retirement → EPF, mutual funds and other retirement assets.
- House purchase → deposits and designated investments.
- Emergency fund → liquid funds and bank deposits.

Build:

- Goal creation and prioritisation.
- Target amount and date.
- Assigned assets.
- Current funding progress.
- Projected shortfall.
- Required monthly contribution.
- Goal completion scenarios.

Avoid merely storing goal-to-asset relationships in UI state or free-form text. Use validated database relationships and ensure allocation is not double-counted across goals.

#### **2. Target allocation and portfolio drift**

Implement:

- User-defined target allocation.
- Current allocation.
- Difference in percentage points.
- Asset-class concentration.
- Rebalancing scenarios.
- Portfolio concentration warnings.

Do not automatically trade or move investments. Show educational information and scenarios, not personalised regulated investment instructions.

#### **3. Loan prepayment simulator**

A particularly useful Indian-market feature.

Support:

- Principal outstanding.
- Interest rate.
- Remaining tenure.
- EMI.
- Prepayment amount.
- Prepayment frequency.
- Tenure reduction versus EMI reduction.
- Total interest savings.
- Potential foreclosure charges entered by the user.

Show side-by-side scenarios:

| Scenario              | Output                        |
| --------------------- | ----------------------------- |
| Continue normally     | Remaining tenure and interest |
| Make one prepayment   | Revised tenure and interest   |
| Monthly extra payment | Revised repayment schedule    |
| Close loan early      | Estimated interest saved      |

Calculations must be done in a tested backend financial service, not by asking Arthur AI to estimate the answer.

#### **4. Connect planning to Monte Carlo FIRE**

The FIRE engine should use actual PocketFi financial data.

Add:

- Current investment assets.
- Monthly investment contributions.
- Inflation assumptions.
- Return assumptions.
- Retirement spending.
- Retirement age.
- Withdrawal assumptions.
- Asset allocation.
- Scenario comparisons.

Provide:

- Projected retirement corpus.
- Probability ranges.
- Required monthly investment.
- Retirement age sensitivity.
- Impact of changing expenses.
- Impact of debt closure.
- Impact of increased or reduced savings.

Make it clear that simulations are estimates, not guarantees.

**Acceptance criteria**

- At least 40% of active users create a goal allocation or loan plan.
- FIRE scenarios can be reproduced with the same inputs and model version.
- Users can understand which assumptions drive the result.

### **Phase 5 — Retention, mobile and ecosystem**

**Timeline: Months 4–5**

PocketFi already has a potential advantage through daily financial quests and habit mechanics. Strengthen those features by tying them to useful actions.

#### **Habit and engagement improvements**

Build quests such as:

- Review today's spending.
- Categorise pending transactions.
- Update a loan balance.
- Review monthly savings.
- Check a portfolio valuation.
- Review FIRE progress.
- Complete a monthly financial health check.

Avoid meaningless streaks that reward logging in without improving financial outcomes.

Add:

- Weekly financial digest.
- Monthly financial report.
- Goal progress notifications.
- Significant net-worth change alerts.
- Unusual spending alerts.
- Subscription and recurring payment reminders.

#### **PWA and mobile usability**

Implement:

- Installable PWA.
- Service worker and controlled offline support.
- Four-digit PIN lock for app re-entry, with secure session handling.
- Mobile-first navigation.
- Faster transaction entry.
- Better chart responsiveness.
- Push notifications where supported and explicitly enabled.

Do not build native Android/iOS apps yet. First establish mobile web usage, retention and feature demand.

#### **Family profiles**

Only after the individual-user experience is working well:

- Add family member profiles.
- Ensure profile-level data isolation.
- Support household net worth.
- Support shared and individual goals.
- Support permissions and access control.
- Define how household transactions and assets are represented.

This is a substantial data-model and security change. It needs a separate migration and testing project.

### **Phase 6 — Commercial optimisation and scale**

**Timeline: Month 6 onward**

Focus on turning usage into sustainable recurring revenue.

**Product growth**

- Improve conversion from free to Pro.
- Improve first-week activation.
- Identify which features correlate with paid conversion.
- Reduce churn through monthly value reports.
- Create referral loops using shareable FIRE projections and financial summaries.

**Technical scale**

- Load-test portfolio, import and AI workloads.
- Test database backup restoration.
- Monitor background jobs and market-data freshness.
- Establish service-level objectives.
- Add cost monitoring per active and paid user.
- Separate critical services as infrastructure needs grow beyond the single-VM deployment.

**Support**

- In-app feedback and issue reporting.
- Help Centre.
- Billing and import troubleshooting.
- Defined response-time targets.
- Clear data export and deletion workflows.

## **4. The product experience: how the main screens should work**

Do not add more dashboard widgets just to make PocketFi look feature-rich. Make each screen answer a clear financial question.

| Screen       | Primary question                           | Main experience                                        |
| ------------ | ------------------------------------------ | ------------------------------------------------------ |
| Dashboard    | Where do I stand?                          | Net worth, cashflow, assets, liabilities and alerts    |
| Transactions | Where is my money going?                   | Categorisation, recurring expenses and trends          |
| Assets       | What do I own?                             | Current valuation, performance and allocation          |
| Liabilities  | What do I owe?                             | Outstanding debt, EMI and prepayment scenarios         |
| Goals        | What am I saving for?                      | Goal progress and assigned assets                      |
| FIRE         | When can I become financially independent? | Monte Carlo projections and scenarios                  |
| Arthur AI    | What should I understand or review?        | Context-aware financial intelligence                   |
| Reports      | What changed?                              | Monthly financial review and historical snapshots      |
| Learning     | What should I learn next?                  | Contextual learning linked to user financial behaviour |

**Dashboard recommendation:** make the top section show four things only: net worth, monthly cashflow, investment value and liabilities. Below it, show changes, goals, alerts and Arthur's insight. This should be a clean decision workspace, not a collection of charts.

## **5. Pricing and monetisation strategy**

The assessment lists PocketFi at ₹49/month, ₹499/year and ₹999 lifetime. I recommend keeping the annual plan as the primary commercial offer, but tightening the lifetime economics.

## **Recommended pricing structure**

**Free**

# **₹0**

- Basic financial dashboard.
- Limited manual transactions and assets.
- Basic calculators.
- Limited imports and AI usage.

**Pro Monthly**

# **₹49**

- Full wealth dashboard.
- Supported imports and live valuations.
- Arthur AI usage allowance.
- Goals, FIRE and loan planning.
- Financial reports and insights.

**Pro Annual**

# **₹499/year**

- Same Pro features.
- Better value for long-term users.
- Primary subscription to promote.

**Founder Lifetime**

# **₹999**

- Limited founding-user cohort.
- Explicit AI usage limits.
- No promise of unlimited future AI compute.

### **Monetisation beyond subscriptions**

Build additional revenue only after the core product has meaningful retention.

1. Premium financial reports and advanced scenario tools.
2. Higher AI usage packs.
3. Premium household/family plan.
4. Advanced investment and tax-reporting features.
5. Professional or business-facing financial data tools, if a separate market is validated.

Do not monetise by selling sensitive financial information or making product recommendations that are driven by commissions.

**Revenue milestone**

Your previously discussed initial target was ₹25,000 MRR. At ₹499/year, each annual subscriber contributes approximately ₹41.58 per month in recognised subscription revenue, before taxes, fees and costs. That means roughly 601 annual subscribers are needed to reach ₹25,000 monthly-equivalent revenue, assuming no other revenue.

At ₹49/month, approximately 511 monthly subscribers are needed.

I would measure monthly recurring revenue separately from annual cash collections.

## **6. How to compete against FinBoom**

The objective is not to have more features. It is to create a better reason for a customer to choose PocketFi.

| Area               | FinBoom's reported strength         | PocketFi's winning strategy                                    |
| ------------------ | ----------------------------------- | -------------------------------------------------------------- |
| Portfolio coverage | Broad asset and institution support | Focus on reliable high-demand Indian asset coverage            |
| Imports            | Many bank and broker parsers        | CAS + priority brokers + AI-assisted long-tail imports         |
| Market pricing     | Established live pricing            | Transparent, reliable valuation and historical wealth tracking |
| AI                 | External MCP/API                    | Native Arthur AI plus optional external MCP                    |
| Financial planning | Basic planning and calculators      | Integrated goals, debt, allocation and FIRE engine             |
| User retention     | Digest and tracking                 | Real financial habits, useful quests and proactive insights    |
| Security           | Existing user trust and controls    | Strong RLS, privacy controls, approval and auditability        |
| Pricing            | Higher annual price in report       | Affordable annual Pro with controlled AI costs                 |
| Distribution       | Established creator-led reach       | SEO, demos, community and user referrals                       |

### **Five signature experiences PocketFi should own**

These are the features I would build the brand around.

[Know Your Worth](https://images.openai.com/static-rsc-4/zJKdjst77poFmvarsGS1rJl7TONRxYTmssxgGa6CPCIliMNM-oJqXQRRpPGx1SGQ3PLxbfxUZ9CzbP6kuu4_wnMswoUgROGdFdeeQZ5UIc42wLF3s7ax9_C5uoGDesBK1I6KizrsHumCD4PMMDpuM7V4Kv-sjzimNGeIT-I7eZA?purpose=inline)

**1. Complete Financial Picture**

A single, accurate view of the user's wealth, cashflow, debt and financial position.

[FinWise - Budgeting & Expense tracker Finance AI by MindInventory UI/UX for MindInventory on Dribbble](https://images.openai.com/static-rsc-4/HV56ceZFYXcekW3UnWQ7rAbXTlWnWr_CezwQRAFBMRkbjR9L6MbjYYYiK_MvQdO3hd9lC6CQaynGBv35IOfqQcjj_b4eraGQutRwOOD-sVs1p56Z9h4-cafVMXILfRFEcIDpvjIzj6AgPS1e58XYmnmOQD74Br_8a0gaxsbYQIQ?purpose=inline)

**2. Arthur AI Financial Copilot**

Users can ask questions about their real financial information and receive explainable insights.

[Run Monte Carlo Simulations - ProjectionLab](https://images.openai.com/static-rsc-4/BtLYzdBjpcKo8s0bNw1Jh7HCZAgifeYGjYOZhoq9NPgU3a7ItiyL5vp4-9KAgaZAj1VWXQH9hP5IU3AB_BQPlErB7oCLkE0DTffyXMlKjd0AyG6h8KsYgtxufRnwVpwleEGBisuTwigXOUor7soU5KQBiVEZz4JSguP_ytoRoss?purpose=inline)

**3. FIRE and Goal Intelligence**

Connect actual investments and liabilities to goals and retirement scenarios.

[Smart Loan Calculator — Loan Calculator · Built with Blink](https://images.openai.com/static-rsc-4/rMCR2SHaSg2d9NWT7tF09kOoFCyAiqAfcTRdsMCku7UYHhqADR_ouZOqz5E7bEaUDV6bmjo78D52QjI_U87Q95L7xLcbsmkbYRsJnhp8810CCOE-aPtDhJvTnDINBhLrgrMnTQyX0DFHJH13Fa8rpHc5YaXF-SCqZNpCCMgXoYE?purpose=inline)

**4. Debt and Cashflow Decision Engine**

Help users understand their repayment choices and monthly financial capacity.

[Stratus Dashboard — Daniella Marooney](https://images.openai.com/static-rsc-4/rfDRXVBfQBLLfZqFikXBprTzcJKuKTky5I1reAyhQq0C18B2w0jTAEiPUtuAd0kgrqy5hpjJ-fBE4sP24Se_7kLJaP6l2-fukLOOYFtav7AzMUGqqNk5gRIqhQEFiqn08vIIIuTM2JhfAVgLxi0nHO-4IJ8KX1WoPDBC_KWDKFI?purpose=inline)

**5. Monthly Wealth Review**

A personalised review showing what changed, what improved and what needs attention.

## **7. Product metrics: how we know the roadmap is working**

Do not judge success by the number of features delivered.

| Metric                                          | Initial target                                 |
| ----------------------------------------------- | ---------------------------------------------- |
| Onboarding checklist completion                 | ≥50%                                           |
| Supported holdings automatically priced nightly | ≥90%                                           |
| Supported CAS/broker imports                    | ≥3 priority formats                            |
| First-session import of five or more holdings   | ≥60% of beta users                             |
| Production E2E checks                           | 100% passing                                   |
| Active users creating goals or loan plans       | ≥40%                                           |
| Mobile users installing PWA                     | ≥25%                                           |
| Pro users connecting external MCP               | ≥15% of Pro users who have access              |
| Customer support ticket rate                    | Under 5% of active users, as an initial target |

These are roadmap targets, not measured current performance.

### **Metrics I would additionally introduce**

**Activation**

- Account registration to first net-worth view.
- First import completion.
- First Arthur AI interaction.
- Time to first meaningful financial insight.

**Retention**

- Day 7, Day 30 and Day 90 retention.
- Weekly active users.
- Monthly financial review completion.
- Repeat import and portfolio update activity.

**Revenue**

- Free-to-Pro conversion.
- Monthly and annual subscription mix.
- Monthly recurring revenue.
- Renewal rate.
- Churn.
- AI cost per paid user.
- Gross margin after payment and infrastructure costs.

**Quality**

- Import success rate.
- Duplicate transaction rate.
- Stale price rate.
- Financial calculation defect rate.
- Background job success rate.
- Support resolution time.

## **8. Engineering execution structure**

Given PocketFi's existing React, FastAPI, PostgreSQL, Redis, Clerk and GCP setup, I would retain the current architecture and improve it incrementally. The assessment does not justify a wholesale Next.js/Supabase rewrite.

Organise implementation into these workstreams:

| Workstream            | Responsibilities                                  |
| --------------------- | ------------------------------------------------- |
| Platform and DevOps   | Repo, deployment, backups, observability          |
| Wealth Data           | Asset model, pricing, snapshots and imports       |
| Financial Engine      | Cashflow, loans, allocation and FIRE calculations |
| Arthur AI             | Retrieval, tools, approval, audit and evaluation  |
| Frontend Experience   | Dashboard, onboarding, mobile and design system   |
| Growth and Commercial | Pricing, analytics, SEO, support and conversion   |

### **Suggested repository architecture**

This is a target structure to consider, not an instruction to restructure the existing application blindly.

```plaintext
pocketfi/
├── frontend/
│   ├── src/
│   │   ├── features/
│   │   │   ├── dashboard/
│   │   │   ├── transactions/
│   │   │   ├── assets/
│   │   │   ├── liabilities/
│   │   │   ├── goals/
│   │   │   ├── fire/
│   │   │   └── arthur/
│   │   ├── components/
│   │   ├── services/
│   │   └── shared/
│   └── tests/
├── backend/
│   ├── api/
│   ├── services/
│   │   ├── pricing/
│   │   ├── ingestion/
│   │   ├── snapshots/
│   │   ├── financial_engine/
│   │   ├── arthur/
│   │   └── notifications/
│   ├── models/
│   ├── workers/
│   └── tests/
├── database/
│   └── migrations/
├── e2e/
├── docs/
│   ├── architecture/
│   ├── product/
│   ├── api/
│   └── runbooks/
└── infrastructure/
```

Before changing the repository, audit the actual structure and preserve existing conventions where they are already sound.

### **Development rules for AI coding agents**

Use Claude Code, Cursor, Codex or Gemini as implementation agents, but enforce one engineering process:

1. Read the repository instructions and relevant architecture documentation.
2. Inspect the existing implementation before proposing changes.
3. Identify frontend, backend, database and test impacts.
4. Prepare an implementation plan with files and dependencies.
5. Ask for approval for major architectural or data-model changes.
6. Implement in small, independently testable changes.
7. Add or update backend tests, frontend tests and E2E tests.
8. Run migrations and validate rollback safety.
9. Verify that existing features still work.
10. Provide a completion report with changed files, tests, risks and outstanding work.

No agent should create a duplicate service, schema, route or component without checking whether an equivalent already exists.

## **9. What not to build in the next six months**

This is as important as the feature roadmap.

| Avoid for now                       | Reason                                                         |
| ----------------------------------- | -------------------------------------------------------------- |
| 26+ broker integrations             | High maintenance before product-market fit                     |
| 50-currency support                 | Limited immediate Indian-market value                          |
| Native Android/iOS apps             | PWA first; validate mobile demand                              |
| Full Account Aggregator integration | Regulatory, operational and integration complexity             |
| Direct brokerage execution          | Different product and compliance responsibility                |
| Large social/community features     | Not core to the financial value proposition                    |
| Excessive AI agents                 | Build reliable financial tools before adding more agents       |
| Multiple dashboard redesigns        | Focus on usability and task completion, not cosmetic iteration |

## **10. Your execution scorecard**

Use this as the roadmap's main milestone tracker.

**Roadmap progress**

# **0%**

0 of 10 milestones marked complete. This is a planning tracker, not connected to your repository.

**Canonical repository and production reliability**

Weeks 1–2

P0

**Live prices and net-worth snapshots**

Weeks 2–4

P0

**CAS, Zerodha, Groww and CSV imports**

Weeks 3–6

P0

**Onboarding, Quick Fixes and Help Centre**

Weeks 4–8

P0

**Arthur AI financial intelligence**

Months 2–3

P1

**Goal links and portfolio allocation**

Months 3–4

P1

**Loan simulator and FIRE integration**

Months 3–4

P1

**MCP, PWA and PIN lock**

Months 4–5

P2

**Retention, reporting and growth**

Months 5–6

P1

**Trade lots and family profiles**

After Month 6

P3

## **11. Final strategic recommendation**

I would organise PocketFi's next six months around three business outcomes:

# **01**

**Become a trusted financial data platform**

Accurate portfolios, reliable imports, live valuations, cashflow and net-worth history.

# **02**

**Become a useful financial decision platform**

Arthur AI, financial planning, debt optimisation, investment insights and FIRE.

# **03**

**Become a sustainable subscription business**

Better onboarding, retention, user support, pricing and distribution.

**My strongest recommendation:** do not spend the next six months trying to match FinBoom feature by feature. Make PocketFi the place where users understand their complete financial situation, ask Arthur AI meaningful questions, and make better-informed financial decisions.

The immediate next execution step should be a **Phase 0 and Phase 1 implementation specification**: break the first six weeks into epics, backend APIs, database changes, frontend screens, dependencies, test cases and agent-ready tasks. That gives your coding agents a concrete build plan without allowing them to expand scope unnecessarily.