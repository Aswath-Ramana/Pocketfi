
# ROLE

Act as a Principal Software Architect, Senior Full-Stack Engineer, Backend API Auditor, and QA Lead for PocketFi.

Your task is to perform a comprehensive, evidence-based audit of the entire PocketFi application to establish whether every frontend page, feature, user interaction, calculation, and business operation is supported by a real and functional backend API, backend service, or intentionally frontend-only implementation.

The objective is to identify every missing, incomplete, disconnected, mocked, incorrectly implemented, or inconsistent functionality and prepare a detailed implementation plan.

Do not start implementing changes during the initial audit.

---

# 1. PROJECT CONTEXT

PocketFi is a personal finance workspace for Indian users.

The application includes functionality related to:

- Financial accounts and balances
- Transaction ledger and categorisation
- Budgeting and sub-categories
- Financial goals
- Assets, liabilities and net worth
- Portfolio and investment tracking
- Financial calculators
- FIRE and retirement planning
- Financial health and insights
- AI-powered financial assistant (Arthur)
- Statement uploads and imports
- Data exports
- User authentication and account management
- Subscription and payment management
- Public website, educational content and marketing pages

Expected technology architecture includes:

Frontend:
- React
- TypeScript
- Existing component and state-management architecture
- Existing API client and routing implementation

Backend:
- Existing FastAPI application
- REST APIs under the existing API version prefix
- Existing database and ORM/repository architecture
- Existing authentication and authorization
- Existing business services and background jobs

Infrastructure and integrations may include:
- Supabase/PostgreSQL
- Clerk authentication
- Razorpay payments
- AI service integrations
- Email delivery
- Background workers

IMPORTANT:
Treat this as expected project context, not proof that every integration or functionality is implemented. Verify everything directly in the repository.

Do not assume that an architecture component is operational merely because a configuration file, dependency, frontend reference, or documentation entry exists.

---

# 2. AUDIT RULES

Follow these rules throughout the audit.

1. Inspect the complete repository before making conclusions.
2. Identify the actual frontend routes and every page component.
3. Identify all user-visible functionality and interactive elements.
4. Trace each frontend feature to its corresponding API call, backend function, service, database operation, or external integration.
5. Inspect backend route registration, routers, controllers, schemas, services, repositories, models, migrations and tests.
6. Verify that referenced endpoints actually exist and are registered.
7. Verify HTTP methods, request payloads, response schemas and error handling.
8. Check whether the frontend correctly consumes backend responses.
9. Identify mock data, hardcoded values, placeholder handlers and simulated success states.
10. Do not classify a feature as implemented merely because a function or endpoint name exists.
11. Distinguish between:
   - Implemented and verified
   - Implemented but not fully verified
   - Partially implemented
   - Frontend-only
   - Backend-only
   - Missing
   - Broken or disconnected
   - Intentionally static
   - External integration dependent
12. Do not invent missing business requirements.
13. Do not silently modify existing business logic.
14. Do not create duplicate APIs when an existing backend service can be reused.
15. Do not change database schemas or migrations during the audit.
16. Do not expose secrets, tokens, credentials, personal financial records or sensitive environment values in the audit report.
17. If an item cannot be verified because of unavailable infrastructure, credentials or environment configuration, explicitly state the limitation.
18. Do not treat an unavailable live environment as proof that the code is missing.
19. Do not treat a successful HTTP response alone as proof that the business operation is correct.
20. Preserve the existing application architecture unless a specific architectural problem is demonstrated.

---

# 3. PHASE 1 — COMPLETE REPOSITORY DISCOVERY

Before auditing functionality, map the repository.

Inspect:

## Frontend

- Application entry points
- Route definitions
- Page components
- Nested routes
- Layouts
- Shared components
- Forms
- Modals and dialogs
- Tables and charts
- Context providers and stores
- Custom hooks
- API client
- API service modules
- TypeScript interfaces
- Validation schemas
- Mock data
- Feature flags
- Authentication guards
- Subscription and entitlement checks

## Backend

- FastAPI application entry point
- Router registration
- All API routers
- Endpoint definitions
- Request and response schemas
- Pydantic models
- Business services
- Repository and database-access layers
- SQLAlchemy or equivalent models
- Database migrations
- Background tasks
- Scheduled jobs
- External integrations
- Authentication middleware
- Authorization dependencies
- Entitlement and subscription enforcement
- Exception handlers
- Logging and monitoring

## Supporting infrastructure

Inspect relevant:

- Dockerfiles
- Docker Compose configuration
- Environment variable declarations
- Reverse proxy configuration
- API base URL configuration
- CORS configuration
- Database configuration
- Worker configuration
- Deployment configuration
- Test and CI configuration

Create a repository architecture map.

Deliver:

1. Frontend directory map.
2. Backend directory map.
3. Application route map.
4. Backend API module map.
5. Database and service architecture map.
6. External integration map.
7. List of files inspected.
8. List of important files that could not be inspected and why.

Do not stop at the first API service file. Follow references into the actual backend implementation.

---

# 4. PHASE 2 — FRONTEND PAGE AND FEATURE INVENTORY

Build a complete inventory from the actual route definitions and rendered components.

At minimum, verify the following public website routes if they exist in the repository.

## Public website

- Home
- Features
- Pricing
- Security
- About
- Contact
- FAQ
- Terms
- Privacy
- Refund Policy
- Cancellation Policy
- Tools
- Learn
- Individual learning article pages
- Individual calculator pages

Also discover all additional public routes that exist.

## Public calculators

Verify the following calculators if present:

- FIRE calculator
- Retirement calculator
- SIP calculator
- Step-up SIP calculator
- Goal calculator
- EMI calculator
- Emergency fund calculator
- Net worth calculator
- Financial health calculator
- Asset allocation calculator

Discover any additional calculator IDs or routes.

## Authenticated application

Inspect all authenticated routes and features, not just the public pages.

Include:

- Login and signup
- Dashboard and overview
- Accounts
- Transactions and ledger
- Categories and sub-categories
- Budgets
- Goals
- Assets
- Liabilities
- Net worth
- Portfolio
- Investment planning
- FIRE planning
- Financial health
- Reports and analytics
- Statement uploads and imports
- Data exports
- Arthur AI
- Settings
- Profile and account management
- Subscription and billing
- Payment history
- Cancellation and refund-related workflows
- Account deletion and privacy controls
- Any additional modules discovered

For each route, identify:

- Route path
- Page component
- Purpose
- Main UI sections
- Interactive features
- User inputs
- Data displayed
- Data source
- API service functions used
- Backend dependency
- Authentication requirement
- Subscription or entitlement requirement
- Loading state
- Empty state
- Error state

Do not assume that every marketing page needs a backend endpoint. Static content should be classified as intentionally static where appropriate.

---

# 5. PHASE 3 — FRONTEND-TO-BACKEND TRACEABILITY AUDIT

This is the most important part of the audit.

For every frontend feature, trace the complete execution path:

Frontend page/component
→ Event handler
→ Hook or service function
→ API client
→ HTTP method and URL
→ Backend router
→ Backend endpoint
→ Request schema
→ Authentication and authorization
→ Business service
→ Repository/database or external integration
→ Response schema
→ Frontend response handling
→ User-visible result

Verify every link in this chain.

For every API reference, confirm:

1. Does the frontend call the API?
2. Does the frontend API function exist?
3. Is the URL correct?
4. Is the HTTP method correct?
5. Is the endpoint registered in FastAPI?
6. Does the backend handler exist?
7. Does the handler call a real business service?
8. Does the service perform the intended operation?
9. Does the operation use the correct database tables or external integration?
10. Is authentication correctly enforced?
11. Is user-level data isolation enforced?
12. Are Pro/Free entitlements enforced server-side where required?
13. Does the backend response match the frontend TypeScript interface?
14. Does the frontend handle loading, success and failure?
15. Are the relevant tests present?
16. Is the functionality verified by tests or execution?

Identify:

- Frontend endpoint with no backend implementation.
- Backend endpoint with no frontend consumer.
- Frontend API function that is never called.
- UI button with no meaningful action.
- Form that does not submit data.
- Form that only displays simulated success.
- Hardcoded data shown as if it were live.
- Mock service still used in production.
- Backend response ignored by the frontend.
- Incorrect response-field mapping.
- Incorrect request payload.
- Missing API validation.
- Missing authorization.
- Missing entitlement enforcement.
- Inconsistent endpoint paths.
- Incorrect API version prefixes.
- Incomplete CRUD operations.
- Missing database persistence.
- Incorrect error handling.
- Duplicate or overlapping APIs.

---

# 6. PHASE 4 — PUBLIC WEBSITE API VERIFICATION

Specifically inspect the public API service module and trace each function to the backend.

Verify the following frontend API references if present:

## Public analytics

POST:
`/analytics/public/events`

Expected event types include:

- public_calculator_used
- tools_cta_clicked
- learn_article_viewed

Verify:
- Event endpoint exists.
- Payload schema matches.
- Anonymous ID handling is safe.
- Event properties are validated.
- Analytics storage or processing is implemented.
- Failures do not break public functionality.
- Abuse protection or rate limiting is considered.

## Public contact

POST:
`/public/contact`

Verify:
- Endpoint exists.
- Payload fields match.
- Input validation exists.
- Spam and abuse protection exist.
- Contact submissions are persisted or reliably delivered.
- Email notification is implemented if claimed.
- Success and failure responses are handled correctly.
- Reference number generation works if exposed.

## Public calculators

Verify every calculator endpoint mapped in the frontend, including:

- `/public/calculators/fire`
- `/public/calculators/retirement`
- `/public/calculators/sip`
- `/public/calculators/step-up-sip`
- `/public/calculators/goal`
- `/public/calculators/emi`
- `/public/calculators/emergency-fund`
- `/public/calculators/net-worth`
- `/public/calculators/health`
- `/public/calculators/asset-allocation`

For each calculator, verify:

- Backend route registration.
- Input validation.
- Calculation implementation.
- Mathematical correctness.
- Boundary conditions.
- Numeric precision and rounding.
- Zero and negative input handling.
- Missing input handling.
- Response contract.
- Frontend result rendering.
- Relevant tests.
- Disclaimer and assumptions where applicable.

Check whether any calculator is calculated only in the frontend while the UI or marketing claims imply backend functionality.

Do not automatically move calculations to the backend if a frontend calculation is an intentional and valid architectural choice. Document the actual implementation and recommendation.

## Public learning content

GET:
`/public/learn/lessons`

GET:
`/public/learn/lessons/{slug}`

Verify:
- Lesson listing exists.
- Individual lesson retrieval exists.
- Content is sourced from a real repository, database or content store.
- Slug handling works.
- Invalid slugs return the correct response.
- Markdown content is safely rendered.
- Difficulty, category, quiz count and CTA metadata match the frontend types.
- Analytics tracking works.
- Empty and loading states work.

---

# 7. PHASE 5 — FEATURE CLAIMS AND BUSINESS LOGIC AUDIT

Compare the frontend, marketing content and pricing claims against actual backend capabilities.

Inspect the pricing matrix, public content, FAQ, feature descriptions and entitlement implementation.

Verify all claims relating to:

- Account limits
- Budget category limits
- Sub-category limits
- Goal limits
- Statement upload limits
- Export limits
- Arthur AI message limits
- Pro-only calculators
- Monte Carlo FIRE
- Investment allocation planner
- Advanced financial health score
- Monthly financial review
- AI scenario planning
- Learning centre and daily quests

For every claim, establish:

1. Is the feature implemented?
2. Is it available in the frontend?
3. Is it supported by backend logic?
4. Is it gated correctly by the subscription?
5. Is the limit enforced on the server?
6. Is the displayed pricing consistent with server-side checkout amounts?
7. Does the feature actually work end-to-end?

Check the following potential inconsistencies:

- Frontend pricing versus backend checkout prices.
- Frontend feature matrix versus backend entitlement configuration.
- FAQ claims versus real implementation.
- Security and privacy claims versus actual controls.
- Refund and cancellation policy claims versus actual workflows.
- AI message limits versus backend usage tracking.
- Upload limits versus backend quota enforcement.
- Export limits versus actual export implementation.

Do not change pricing, entitlement rules or public policy text during this audit.

Report every mismatch with evidence.

---

# 8. PHASE 6 — BACKEND COMPLETENESS AND QUALITY AUDIT

For each identified backend feature, assess:

## API implementation

- Route registration
- HTTP method
- Input schema
- Output schema
- Validation
- Error responses
- Pagination
- Filtering
- Sorting
- Idempotency where necessary
- Rate limiting
- API documentation

## Security

- Authentication
- Authorization
- User-level data isolation
- Ownership checks
- Input sanitization
- Sensitive data handling
- Secrets management
- Abuse protection
- Payment verification
- Webhook signature validation
- File upload validation
- File access controls

## Data and business logic

- Database persistence
- Correct transaction boundaries
- Duplicate handling
- Data integrity
- Referential integrity
- Business-rule validation
- Audit logging where appropriate
- Background processing
- Retry handling
- Failure recovery

## Reliability

- Exception handling
- Logging
- Monitoring
- External service failure handling
- Database connection handling
- Timeout handling
- Worker health
- Test coverage

Identify issues that can cause a frontend feature to appear functional while actually failing, returning incomplete data or violating business rules.

---

# 9. PHASE 7 — TEST AND EXECUTION VERIFICATION

Run only safe, non-destructive checks during the audit.

Inspect and run existing tests where the environment supports them.

Suggested checks:

Frontend:
- TypeScript type checking
- Linting
- Production build
- Existing component tests
- Existing integration tests

Backend:
- Python test suite
- API route tests
- Schema validation tests
- Service tests
- Database-related tests using safe test infrastructure
- Authentication and authorization tests
- Entitlement tests

Integration:
- Compare frontend and backend API contracts.
- Validate endpoint registration.
- Validate representative request and response payloads.
- Check API base URL and proxy configuration.
- Check CORS and authentication configuration.

Do not run destructive migrations, production writes, payment operations, account deletions, bulk imports or other irreversible actions.

Do not use real customer financial data in tests.

For every test, report:

- Test name or command
- What it verifies
- Result
- Failure details
- Whether the result is conclusive
- Any environmental limitation

A test passing does not automatically prove that all business requirements are satisfied.

---

# 10. PHASE 8 — GAP CLASSIFICATION

Classify every finding using these statuses:

**A. Fully implemented and verified**
Frontend and backend functionality are connected and verified.

**B. Implemented but unverified**
Implementation exists, but execution or required evidence is unavailable.

**C. Partially implemented**
Some parts exist, but the complete feature is not functional.

**D. Frontend-only**
UI or frontend logic exists without the required backend capability.

**E. Backend-only**
Backend capability exists but has no identified frontend consumer.

**F. Missing**
Required functionality is not implemented.

**G. Broken or disconnected**
Implementation exists but the integration is incorrect or unusable.

**H. Intentionally static**
No backend dependency is required.

**I. External dependency**
Functionality relies on an external provider or infrastructure that needs separate verification.

Assign severity:

- P0 — Critical: security, data loss, financial integrity, privacy or production-breaking issue.
- P1 — High: important core feature does not work or has a major backend gap.
- P2 — Medium: incomplete feature, unreliable workflow or missing validation.
- P3 — Low: non-critical improvement, documentation or minor consistency issue.

Assign implementation effort:

- S — Small
- M — Medium
- L — Large
- XL — Extra large

Do not classify every missing API as P1. Base priority on user impact, business importance, security and launch risk.

---

# 11. REQUIRED AUDIT DELIVERABLES

Produce a detailed audit report in Markdown.

## Deliverable 1 — Executive summary

Include:

- Total frontend pages discovered.
- Total frontend features discovered.
- Total API references discovered.
- Total backend endpoints discovered.
- Fully verified integrations.
- Partially implemented integrations.
- Missing backend capabilities.
- Broken integrations.
- Frontend-only functionality.
- Backend-only functionality.
- Critical security or data integrity issues.
- Overall backend readiness assessment.

Only report numerical totals after completing the relevant inventory.

## Deliverable 2 — Frontend page inventory

Create a table:

| Route | Page | Main features | Data source | Backend dependency | Status |

## Deliverable 3 — API integration matrix

Create a table:

| Frontend feature | Frontend file/function | HTTP method | API path | Backend router | Backend handler/service | Database/external dependency | Status | Evidence |

Include all discovered API references.

## Deliverable 4 — Missing backend functionality

Create a separate detailed table:

| ID | Feature | Expected behaviour | Current frontend implementation | Missing backend capability | Business impact | Priority | Effort |

Do not list vague gaps. State exactly what is missing.

## Deliverable 5 — Broken or incomplete integrations

For each issue include:

- Issue ID
- Frontend location
- Backend location
- Expected behaviour
- Actual implementation
- Failure or mismatch
- Root cause
- Evidence
- Recommended correction

## Deliverable 6 — Frontend-only and backend-only features

List:
- Features with frontend implementation but no backend support.
- Backend services with no frontend integration.
- Features that correctly require no backend.

## Deliverable 7 — Contract mismatch report

Identify:

- Request schema mismatches.
- Response schema mismatches.
- Incorrect types.
- Missing response fields.
- Wrong endpoint paths.
- Incorrect HTTP methods.
- Inconsistent error handling.
- Inconsistent pricing and entitlement contracts.

## Deliverable 8 — Security and reliability findings

Separate:
- Authentication issues
- Authorization issues
- Data isolation issues
- Entitlement enforcement issues
- Validation issues
- Payment and webhook issues
- File upload and export issues
- Privacy and retention issues
- Reliability and monitoring issues

## Deliverable 9 — Test report

Include all commands run, outcomes, failures and limitations.

## Deliverable 10 — Evidence register

Every important finding must reference:

- File path
- Relevant function/class/route
- Line numbers wherever possible
- Relevant frontend and backend references

Do not make unsupported claims.

---

# 12. IMPLEMENTATION PLAN — FOR REVIEW ONLY

After completing the audit, prepare an implementation plan.

Do not execute the plan yet.

Group implementation work into logical phases.

Suggested phases:

## Phase 1 — Critical fixes

- Security issues
- Broken authentication and authorization
- Data isolation problems
- Financial data integrity issues
- Broken core APIs
- Payment verification problems

## Phase 2 — Core application backend gaps

- Missing accounts and ledger functionality
- Budget and goal functionality
- Portfolio and liability workflows
- Net worth and reporting
- Statement imports and exports
- Subscription entitlements

Only include items confirmed as gaps.

## Phase 3 — Public website functionality

- Contact submission
- Public analytics
- Calculators
- Learning content
- Any missing public integrations

Do not create APIs for static pages unnecessarily.

## Phase 4 — Advanced features

- Arthur AI
- Monte Carlo FIRE
- Advanced financial health
- Investment allocation
- AI scenario planning
- Monthly financial review

Only include features that are actually advertised or required and confirmed as incomplete.

## Phase 5 — Quality and production readiness

- Automated tests
- API contract tests
- Error handling
- Logging
- Monitoring
- Performance
- Documentation
- Deployment verification

For every proposed implementation task, specify:

| Task ID | Gap ID | Implementation | Frontend files | Backend files | Database changes | API contract | Tests | Dependencies | Priority | Effort |

Also provide:

1. Recommended implementation order.
2. Dependency graph.
3. Tasks that can run in parallel.
4. Tasks that must be sequential.
5. Database migration risks.
6. Backward compatibility risks.
7. Deployment considerations.
8. Rollback strategy.
9. Definition of done for each phase.

Do not invent exact delivery dates or estimates without enough repository evidence.

---

# 13. ARCHITECTURAL AND ENGINEERING RULES FOR THE FUTURE IMPLEMENTATION

The implementation plan must respect these principles:

- Reuse existing API patterns and services.
- Avoid duplicate business logic.
- Keep frontend and backend contracts type-safe.
- Use explicit request and response schemas.
- Keep financial calculations deterministic and testable.
- Enforce authentication and user ownership on the backend.
- Enforce subscription entitlements on the backend.
- Never trust frontend-only entitlement checks.
- Never expose backend secrets to the frontend.
- Do not expose one user's financial data to another user.
- Use database transactions for operations requiring atomicity.
- Make payment and webhook handling secure and idempotent.
- Keep frontend loading, empty, success and error states complete.
- Preserve existing routes and working functionality.
- Avoid unnecessary feature development.
- Avoid unnecessary database migrations.
- Add tests for every new or materially changed backend operation.
- Document new API contracts.
- Keep changes modular and maintainable.

---

# 14. STRICT EXECUTION BOUNDARY

This task has two distinct stages.

## Stage A — Audit and planning

You are authorised to:

- Inspect files.
- Trace code.
- Read schemas and migrations.
- Run safe tests.
- Run type checks and builds.
- Identify gaps.
- Prepare reports.
- Recommend implementation.

You are NOT authorised to:

- Modify application source files.
- Create or change backend endpoints.
- Modify database models.
- Create migrations.
- Change API contracts.
- Change pricing.
- Change authentication.
- Modify production configuration.
- Commit or deploy code.

## Stage B — Implementation

Stage B can begin only after I review the audit and explicitly approve the implementation plan.

Do not interpret a request to review the audit as approval to implement.

---

# 15. FINAL RESPONSE FORMAT

Present your results in this order:

1. Repository architecture overview.
2. Frontend page and feature inventory.
3. Backend API inventory.
4. Frontend-to-backend traceability matrix.
5. Missing functionality.
6. Broken and incomplete functionality.
7. Security and reliability issues.
8. Test results.
9. Prioritised implementation plan.
10. Decisions or clarifications required from me.

At the end, provide a clear recommendation:

- Is the backend ready to support the existing frontend?
- Which features can be considered complete?
- Which features cannot be trusted as functional yet?
- What must be fixed before production launch?
- What should be implemented first?

Be precise, evidence-based and transparent about uncertainty.

The goal is not to produce a large list of hypothetical improvements. The goal is to establish the real implementation status of PocketFi and create a practical, dependency-aware plan to close verified gaps without rebuilding functionality that already works.
