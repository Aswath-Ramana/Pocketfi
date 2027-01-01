# **PocketFi — Final Stage B Implementation Execution Plan**



Decisions incorporated

Implementation plan



The three decisions are now incorporated:

1. **Homepage:** Compare `HomeLandingPage.tsx` and `LandingPage` before selecting the canonical homepage.
2. **Admin pricing:** Extend backend admin pricing controls to support Pro monthly, annual and lifetime pricing.
3. **Beta-user migration:** Audit existing localStorage data first and prepare a migration strategy before changing persistence.

My recommendation is to execute Stage B as a controlled full-stack integration project, not a frontend rewrite or backend rebuild.

The audit identified that the backend already has substantial functionality, while many frontend modules remain mocked. The implementation should reuse those backend capabilities wherever they are correct.&#x20;

pocketfi_capability_audit_report.md



## **1. Target architecture**

The desired application architecture should look like this:

**PocketFi React + TypeScript frontend**

Public website · Authenticated app · Admin · Billing

**Central API infrastructure**

API client · Session management · Error handling · Type-safe contracts

**FastAPI&#x20;**`/api/v1`

Auth · Ledger · Accounts · Budget · Goals · FIRE · AI · Billing · Admin

**PostgreSQL**

Persistent financial data

**External services**

Clerk · Razorpay · AI · Email

**Background workers and integrations**

Imports · Notifications · Outbox · Scheduled jobs

### **Architecture principles**

- FastAPI is the authoritative source for persistent user data.
- The frontend must not independently determine subscription access.
- Existing financial business logic should remain in backend services.
- Use local storage only for appropriate preferences and temporary client-side state.
- Offline operations must have explicit reconciliation and duplicate prevention.
- All authenticated API operations must enforce user ownership.
- API contracts must be consistent between TypeScript and Pydantic.
- No feature should show simulated success when the backend operation failed.

## **2. Implementation phases**

I recommend eight phases, with an explicit review gate after each major milestone.

## **Execution roadmap**

1. **Phase 0 — Pre-implementation verification**

   P0

   Confirm repository state, baseline builds, homepage comparison, data migration assessment and backend contracts.
2. **Phase 1 — API foundation**

   P0

   Implement the central API client, session handling, common errors and API contracts.
3. **Phase 2 — Authentication and onboarding**

   P0

   Replace mocked authentication, establish real user sessions and connect onboarding.
4. **Phase 3 — Billing and admin pricing**

   P0

   Integrate Razorpay, reconcile prices, implement admin pricing controls and verify subscription lifecycle.
5. **Phase 4 — Core finance integration**

   P1

   Replace mock APIs across the main finance application and migrate existing beta-user data safely.
6. **Phase 5 — Advanced modules**

   P1

   Connect Arthur, FIRE, learning, engagement, notifications and administration.
7. **Phase 6 — Public website and calculator completion**

   P1

   Repair public API integration, calculators, contact and learning content.
8. **Phase 7 — QA and production readiness**

   P0 release gate

   Run security, data-integrity, contract, regression, build and end-to-end verification.

### **Phase 0 — Pre-implementation verification**

This phase is particularly important because the audit could not execute the full test suites.

**Tasks**

| ID   | Task                                     | Required output                   |
| ---- | ---------------------------------------- | --------------------------------- |
| P0.1 | Verify repository and Git state          | Baseline and branch               |
| P0.2 | Run frontend build and TypeScript checks | Existing errors documented        |
| P0.3 | Run backend tests                        | Existing failures documented      |
| P0.4 | Compare homepage implementations         | Canonical homepage recommendation |
| P0.5 | Review localStorage data structures      | Beta-user migration inventory     |
| P0.6 | Verify API contracts against backend     | Confirmed endpoint matrix         |
| P0.7 | Review deployment and environment setup  | Integration readiness report      |

**Homepage decision process**

Compare both homepage implementations against:

- Design quality and existing 3D direction.
- Responsive layout.
- Existing functionality.
- SEO and metadata.
- Pricing consistency.
- Public API dependencies.
- Accessibility.
- Component reuse.
- Performance.

Do not choose based only on visual appearance. Recommend one canonical homepage and identify components worth reusing from the other.

**Data migration investigation**

Inspect:

- `PocketFiContext.tsx`
- `INITIAL_STATE`
- Existing localStorage keys and versions.
- Ledger, accounts, assets, liabilities, budgets and goals.
- User preferences and settings.
- Existing beta-user data compatibility.
- Existing backend import and create/update endpoints.

Produce a migration specification with field mapping, duplicate detection, ownership, conflict resolution, backup and rollback.

No data should be deleted or overwritten during this investigation.

### **Phase 1 — API foundation**

**Priority: P0**

The missing API client is the first confirmed technical blocker.

| ID   | Task                  | Implementation                                 |
| ---- | --------------------- | ---------------------------------------------- |
| P1.1 | Central API client    | `src/services/api/client.ts`                   |
| P1.2 | Request configuration | Base URL, credentials, headers                 |
| P1.3 | Session handling      | Refresh and expiration handling                |
| P1.4 | Error normalisation   | Consistent API error types                     |
| P1.5 | HTTP status handling  | 401, 402, 403, 404, 422, 429, 5xx              |
| P1.6 | API contracts         | TypeScript interfaces matching backend schemas |
| P1.7 | Observability         | Safe request/error logging                     |

Important requirements:

- Avoid simultaneous session-refresh race conditions.
- Avoid infinite refresh loops.
- Do not retry non-idempotent financial writes automatically.
- Do not log financial payloads, tokens or sensitive personal information.
- Handle network failures without losing unsaved user input.
- Keep CSRF protection compatible with the backend's actual configuration.

**Completion criteria:** Public and authenticated API modules can use the shared client, and automated tests cover its main behaviours.

### **Phase 2 — Authentication and onboarding**

**Priority: P0**

Replace the existing mocked `authApi.ts` behaviour.

| ID   | Task                   | Scope                                        |
| ---- | ---------------------- | -------------------------------------------- |
| P2.1 | Signup                 | Connect `/auth/signup`                       |
| P2.2 | OTP verification       | Connect `/auth/verify-otp`                   |
| P2.3 | Login                  | Connect `/auth/login`                        |
| P2.4 | Google SSO             | Connect existing supported SSO flow          |
| P2.5 | Session restoration    | Connect `/auth/me` or verified equivalent    |
| P2.6 | Session refresh/logout | Use existing backend routes                  |
| P2.7 | Forgot/reset password  | Connect existing endpoints                   |
| P2.8 | Onboarding             | Persist onboarding state                     |
| P2.9 | Reactivation           | Connect existing account lifecycle behaviour |

Do not retain Apple SSO controls if the actual supported product decision is Google-only.

**Completion criteria:**

- New user can register.
- OTP can be verified.
- Existing user can log in.
- Session survives refresh.
- Logout invalidates the session appropriately.
- Protected routes reject unauthenticated users.
- User-specific information is loaded from the backend.

### **Phase 3 — Billing and admin pricing**

**Priority: P0**

This phase has two workstreams.

**A. Customer billing integration**

| ID   | Task                                    |
| ---- | --------------------------------------- |
| P3.1 | Fetch available plans from backend      |
| P3.2 | Integrate Razorpay order creation       |
| P3.3 | Implement checkout UI                   |
| P3.4 | Verify payment server-side              |
| P3.5 | Implement payment status polling        |
| P3.6 | Connect subscription management         |
| P3.7 | Implement cancellation and reactivation |
| P3.8 | Display payment history                 |
| P3.9 | Handle failed and pending payments      |

All prices must come from an authoritative backend plan configuration.

The audit currently identifies the following pricing discrepancy:

| Plan     | Backend/public pricing in audit | Other frontend references |
| -------- | ------------------------------- | ------------------------- |
| Monthly  | ₹49                             | ₹499                      |
| Annual   | ₹499                            | ₹4,999                    |
| Lifetime | ₹999                            | Inconsistent references   |

The implementation should reconcile these against the approved backend configuration rather than hardcoding prices in components.

**B. Admin pricing extension**

Extend the backend admin pricing configuration to support:

- `pro_monthly_inr`
- `pro_annual_inr`
- `pro_lifetime_inr`

Requirements:

- Only authorised admins can update pricing.
- Validate currency and price boundaries.
- Define how existing subscribers are affected.
- Preserve historical payment records.
- Use versioned or auditable configuration changes.
- Ensure checkout uses the effective server-side price.
- Test concurrent configuration updates.
- Do not allow the frontend to override the payment amount.

Also remove stale fake promo codes unless they are confirmed as real supported promotions.

**Completion criteria:** A real subscription purchase can be completed and verified, with consistent plan information throughout the website and admin interface.

### **Phase 4 — Core finance integration**

**Priority: P1 — Largest development phase**

This phase replaces mock implementations with real backend services.

| Module      | Frontend integration           | Backend capability to reuse             |
| ----------- | ------------------------------ | --------------------------------------- |
| Dashboard   | Summary and charts             | Dashboard                               |
| Accounts    | Account CRUD                   | Accounts                                |
| Ledger      | Transaction CRUD and filters   | Ledger                                  |
| Assets      | Asset CRUD                     | Portfolio                               |
| Liabilities | Liability CRUD                 | Portfolio                               |
| Budget      | Budget and category management | Budget                                  |
| Goals       | Goal creation and tracking     | Goals                                   |
| FIRE        | FIRE calculations              | FIRE                                    |
| Net worth   | History and calculation        | Portfolio/dashboard                     |
| Imports     | Upload and ingestion           | Parser/ingestion                        |
| Reports     | Financial reports              | Existing reporting services, if present |
| Settings    | Profile and preferences        | Auth/user settings                      |

For each module, implement:

1. Backend response mapping.
2. API integration.
3. Loading state.
4. Empty state.
5. Error state.
6. Create/update/delete operations where supported.
7. Pagination and filtering where appropriate.
8. Server-side access control.
9. Automated tests.

#### **Beta-user migration subproject**

This must run before removing or replacing localStorage persistence.

**Migration sequence**

1. Inventory existing local data and versions.
2. Define canonical backend-to-frontend field mappings.
3. Implement a safe export/backup mechanism.
4. Build migration preview and validation.
5. Detect duplicates and conflicting records.
6. Associate records with the authenticated user.
7. Import using safe, repeatable operations.
8. Compare source and destination record counts and totals.
9. Obtain successful verification before retiring legacy persistence.

The migration must be idempotent: retrying it should not create duplicate accounts or transactions.

If existing beta-user data is not available to inspect, the agent must clearly report this and provide a user-safe migration design rather than assuming no data exists.

### **Phase 5 — Advanced modules**

**Priority: P1**

| Module             | Implementation                                      |
| ------------------ | --------------------------------------------------- |
| Arthur AI          | Connect chat, quota and proposal APIs               |
| Proposal approvals | Connect approve/reject actions                      |
| Learning           | Connect lesson progress and tracking                |
| Engagement         | Connect quests and activity                         |
| Notifications      | Connect preferences and notifications               |
| Feedback           | Connect ticket submission and history               |
| Admin              | Connect users, usage, billing and audit information |

Additional checks:

- AI usage limits enforced server-side.
- AI proposals validated before financial records are modified.
- User approval required for consequential financial changes.
- Failed AI requests do not consume quota incorrectly.
- Admin APIs are protected by role checks.
- Admin dashboard metrics use real backend data.
- Learning progress is persisted to the correct account.

### **Phase 6 — Public website and calculators**

**Priority: P1**

Tasks:

- Repair missing `publicApi.ts` dependency.
- Connect contact form.
- Connect public analytics.
- Connect learning hub and lesson detail pages.
- Verify all ten calculator integrations.
- Correct missing result mapping for goal, emergency fund and allocation.
- Reconcile homepage selection from Phase 0.
- Verify public pricing claims and calculator disclaimers.

Static marketing, legal and informational pages should remain static unless there is a genuine content-management requirement.

Do not create backend endpoints just to make every page use an API.

### **Phase 7 — QA and production readiness**

**Priority: release gate**

Required test areas:

| Area        | Test requirements                                      |
| ----------- | ------------------------------------------------------ |
| API         | Route and contract tests                               |
| Auth        | Signup, OTP, login, session and logout                 |
| Security    | IDOR, ownership, role and entitlement checks           |
| Ledger      | CRUD, duplicates and financial consistency             |
| Imports     | Invalid files, duplicate rows and partial failures     |
| Billing     | Order, signature, webhook and duplicate event handling |
| Migration   | Idempotency, reconciliation and rollback               |
| AI          | Quota, proposal and failure handling                   |
| Public site | Calculators, contact, learning and analytics           |
| Frontend    | TypeScript, lint, build and UI regression              |
| Deployment  | Environment, proxy, CORS and production smoke tests    |

No production migration or payment operation should be used as a substitute for safe automated tests.

## **3. Implementation task register**

This is the proposed high-level tracking structure. The agent should expand it into individual file-level tasks after Phase 0.

| ID        | Workstream                           | Priority | Effort |
| --------- | ------------------------------------ | -------- | ------ |
| P0.1–P0.7 | Discovery and verification           | P0       | M      |
| P1.1–P1.7 | API infrastructure                   | P0       | M      |
| P2.1–P2.9 | Authentication                       | P0       | L      |
| P3.1–P3.9 | Billing                              | P0       | L      |
| P3.10     | Admin pricing extension              | P1       | M      |
| P4.1      | Dashboard                            | P1       | M      |
| P4.2      | Accounts and assets                  | P1       | M      |
| P4.3      | Ledger                               | P1       | L      |
| P4.4      | Budget                               | P1       | M      |
| P4.5      | Goals and FIRE                       | P1       | M      |
| P4.6      | Imports and exports                  | P1       | L      |
| P4.7      | Beta-user migration                  | P0       | L      |
| P5.1      | Arthur AI                            | P1       | L      |
| P5.2      | Learning and engagement              | P2       | M      |
| P5.3      | Admin and feedback                   | P1       | M      |
| P6.1      | Public API repair                    | P0       | S      |
| P6.2      | Calculator mapping                   | P1       | S      |
| P6.3      | Public learning/contact/analytics    | P1       | M      |
| P7.1      | Automated regression and security QA | P0       | L      |

Effort is indicative, not a delivery commitment. The exact file list, API contracts and task breakdown must be validated against the repository.

## **4. Dependency and parallel execution strategy**

The following workstreams can be parallelised once their prerequisites are satisfied.

Phase 0: RepositoryverificationPhase 1: API client andcontractsPhase 2: AuthenticationPhase 3: Billing and pricingPhase 4: Core financeintegrationBeta-user migration andreconciliationPhase 5: Advanced modulesPhase 6: Public APIs andcalculatorsPhase 7: End-to-end QA

**Parallel work recommendations**

- Public API repair and calculator mapping can be worked on independently after the API foundation.
- Billing and authentication can progress in parallel after the shared client is ready.
- Advanced modules can be split between independent modules once session handling and common API contracts are stable.
- Admin pricing backend and its frontend can be developed in coordinated branches against an agreed contract.

**Keep sequential**

- Do not begin authenticated data integration before session architecture is stable.
- Do not retire localStorage before the migration assessment and validation.
- Do not release checkout before backend price authority and payment verification are established.
- Do not release the entire application before cross-module data-isolation tests.

## **5. Repository and Git operating model**

I recommend using one integration branch and feature branches for independent workstreams.

Suggested branches:

```plaintext
main
└── integration/pocketfi-stage-b
    ├── feature/api-foundation
    ├── feature/auth-integration
    ├── feature/billing-integration
    ├── feature/admin-pricing
    ├── feature/core-finance-api
    ├── feature/beta-data-migration
    ├── feature/advanced-modules
    └── feature/public-api-integration
```

Rules:

- Never commit directly to `main`.
- Create a baseline commit before implementation.
- Keep backend and frontend changes together when they depend on the same contract.
- Require tests before merging.
- Review database migrations separately.
- Do not combine unrelated large changes into one pull request.
- Keep a changelog of API contract changes.
- Never commit environment secrets or production data.

## **6. Definition of done**

A module is not complete merely because its API call has been written.

Each feature must satisfy these conditions:

## **Feature completion checklist**

- Frontend calls the correct backend endpoint.
- Backend operation is genuinely implemented.
- Request and response contracts match.
- User authentication is enforced.
- User ownership is enforced.
- Subscription rules are enforced server-side where applicable.
- Database changes persist correctly.
- Loading, empty, success and error states work.
- No production mock or fake success remains.
- Unit and integration tests pass.
- Existing functionality has no regression.
- Documentation is updated.

For finance operations, additionally verify that balances, transaction totals and net worth calculations remain consistent after create, update, delete and import operations.

## **7. Stage B release gates**

| Gate   | Required approval                                        |
| ------ | -------------------------------------------------------- |
| Gate 0 | Audit baseline, homepage decision and migration strategy |
| Gate 1 | API client and contract tests                            |
| Gate 2 | Authentication and session verification                  |
| Gate 3 | Billing, pricing and payment verification                |
| Gate 4 | Core financial workflows and migration reconciliation    |
| Gate 5 | Advanced and public feature verification                 |
| Gate 6 | Full regression, security and deployment readiness       |

A failed gate means the dependent work cannot be marked production-ready.

## **8. Files and documentation to maintain**

Ask the implementation agent to maintain these project documents:

```plaintext
docs/
└── implementation/
    ├── stage-b-master-plan.md
    ├── architecture-and-data-flow.md
    ├── api-contract-matrix.md
    ├── frontend-backend-coverage.md
    ├── beta-user-migration-plan.md
    ├── migration-reconciliation-report.md
    ├── admin-pricing-specification.md
    ├── implementation-progress.md
    ├── testing-and-qa-report.md
    ├── deployment-and-rollback.md
    └── decisions-and-assumptions.md
```

Update the coverage matrix as each feature is completed. Keep a record of the actual evidence, not just a manually changed status.

## **9. Final implementation prompt for Cursor / Claude Code**

Use the following as the execution instruction once you have placed the plan in the repository. It preserves the review boundary and your three decisions.



# POCKETFI STAGE B — FULL-STACK IMPLEMENTATION

Act as Principal Software Architect, Senior Full-Stack Engineer, Backend Engineer and QA Lead.

Implement the approved PocketFi Stage B plan using the existing repository.

## Approved decisions

1. Compare `HomeLandingPage.tsx` and `LandingPage` before selecting the canonical homepage. Document the comparison and recommendation.
2. Extend admin pricing controls to support Pro monthly, annual and lifetime pricing.
3. Audit beta-user localStorage data first and prepare a safe migration strategy before changing persistence.

## Execution rules

- Start with Phase 0 verification.
- Read the existing Stage A audit and implementation plan.
- Verify the current Git branch and working tree.
- Run baseline checks before making changes.
- Never overwrite unrelated user changes.
- Preserve existing architecture and backend business logic wherever possible.
- Do not rebuild an existing backend feature without proving it is inadequate.
- Do not create duplicate endpoints.
- Never hardcode production pricing in frontend components.
- Never trust frontend-only subscription checks.
- Never expose secrets or sensitive user data.
- Preserve existing beta-user data.
- Use safe, idempotent migration mechanisms.
- Maintain backward compatibility where reasonably possible.
- Write tests for every material change.
- Keep documentation and coverage matrices current.

## Implementation workflow

For each phase:

1. Inspect the affected frontend and backend code.
2. Confirm the existing API contract.
3. Identify exact files to modify.
4. Identify database changes, if any.
5. Explain the intended implementation and risks.
6. Implement the smallest complete solution.
7. Add or update tests.
8. Run relevant checks.
9. Inspect the diff.
10. Update documentation and coverage status.
11. Report the outcome and unresolved issues.

Do not mark a task complete based only on code creation. It must be supported by relevant test evidence.

## Review boundaries

- Phase 0 must produce the homepage comparison and beta-user migration assessment before those decisions are implemented.
- Database migrations must be separately reviewed.
- Financial data migration must have backup, validation, reconciliation and rollback planning.
- Payment and production operations must never be performed using test credentials or real customer data interchangeably.
- Production deployment requires explicit approval.
- Never delete existing user data as a shortcut.

## Reporting

Maintain:

- `docs/implementation/implementation-progress.md`
- `docs/implementation/frontend-backend-coverage.md`
- `docs/implementation/testing-and-qa-report.md`
- `docs/implementation/decisions-and-assumptions.md`

At the end of each phase, report:

- Completed tasks
- Files changed
- APIs connected
- Tests run and results
- Database changes
- Security considerations
- Remaining issues
- Next phase dependencies

Do not silently skip failed tests or environmental limitations.

## Authorisation

You are authorised to implement the approved Stage B work in the development repository, following the phase gates above.

You are not authorised to:

- Deploy to production.
- Run destructive production migrations.
- Modify production financial records.
- Execute live payments.
- Delete existing beta-user data.
- Change product pricing outside the approved admin-pricing scope.
- Introduce unrelated product features.

Begin with Phase 0. Present its findings and migration recommendation before proceeding with the data migration or selecting the canonical homepage.

## **10. My final recommendation**

The biggest risk is not that PocketFi lacks features. It is that the frontend currently gives the appearance of a functioning finance application while many of its operations are still simulated locally.

Therefore, I would measure Stage B success using these five outcomes:

1. **Real user accounts:** authentication and sessions work end-to-end.
2. **Real financial data:** accounts, transactions, budgets, assets and goals persist through backend APIs.
3. **Financial integrity:** calculations, imports, balances and migration are reconciled.
4. **Real monetisation:** pricing, payments, subscriptions and entitlements agree.
5. **Verified functionality:** every feature in the application has an evidence-backed completion status.

**The first implementation milestone should be Phase 0, not immediate coding.** It will resolve the homepage choice, establish the actual baseline and protect beta-user data before the architecture changes.

That gives PocketFi a controlled path from its current mocked frontend to a genuinely integrated, production-capable application without rebuilding the backend unnecessarily.
