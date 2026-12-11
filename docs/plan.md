# FinTrack engineering plan

Treat this as a **long-lived personal finance product**, built to support more users and integrations later without introducing distributed-system complexity before it is needed. The current repository is a Next.js starter; I recommend growing it first as a **modular monolith** with clear boundaries between finance features, identity, storage, and observability. A separate worker can be added when scheduled work or bill extraction warrants it.

## 1. Repository foundations — do this first

Establish consistent development and review practices before adding finance features.

- **Code quality:** configure ESLint, TypeScript strict checks, formatting, and staged-file linting. Use Husky for fast local pre-commit checks, but treat CI as authoritative because hooks can be skipped.
- **Tests:** add a unit test runner and coverage reporting; define integration tests against real MongoDB behavior; add browser end-to-end tests for critical user flows. Keep tests for money, recurrence, and permissions close to the code they protect.
- **Pull requests:** add a PR template covering purpose, linked issue, implementation notes, test evidence, screenshots where relevant, and migration or security impact. Use small feature-focused PRs.
- **GitHub Actions:** run install, lint, typecheck, unit tests, integration tests, and build on pull requests. Add dependency and image scanning, and keep credentials out of pull-request workflows from forks.
- **Main branch protection:** require pull requests, successful required checks, and resolved review conversations; prevent force pushes and deletion. Configure the ruleset using `gh` once the repository and default branch are confirmed.
- **Commit and release conventions:** adopt Conventional Commits and a release automation workflow that calculates versions, generates a detailed changelog, and creates a GitHub release when changes merge to `main`. Define how breaking changes and maintenance releases are labeled.
- **Local services:** run MongoDB, Keycloak with its own PostgreSQL database, and the local
  S3-compatible development service. Build the archived MinIO Community Edition from a pinned
  source release because its published container is no longer anonymously pullable. Import a
  Keycloak realm with local admin/viewer users and keep all credentials local-only.

**Done when:** a clean checkout can install dependencies, run checks and tests, start the local services, and produce the same required CI checks as a pull request.

## 2. Application architecture

Keep one deployable application initially, but make module ownership clear:

- **Identity and access:** Keycloak owns authentication, users, and global role assignment; the
  application verifies tokens, maps roles to capabilities, and enforces resource and account scope.
- **Finance modules:** accounts, categories, transactions, recurring items, refunds, income and deductions, loans, and reporting.
- **Data access:** Mongo repositories and versioned migrations, kept behind module-specific interfaces.
- **Object storage:** an S3-compatible storage interface; MinIO Community Edition is archived and
  suitable only as a pinned local compatibility target, so select a maintained production server
  before storing valuable documents.
- **Background work:** keep synchronous flows simple at first; introduce a worker for recurring schedule processing, document extraction, or other retryable long-running jobs as needed.
- **Observability:** structured JSON logs with redaction, request IDs, and OpenTelemetry trace
  correlation; use one service/resource naming convention across modules.

Avoid microservices initially. They add deployment, networking, and consistency costs before we know where independent scaling or ownership is needed.

## 3. MongoDB and financial data integrity

MongoDB can support this product, but financial correctness needs explicit design.

- Maintain a **migration ledger** and ordered migration scripts. Apply migrations deliberately in each environment; do not treat application startup as an unreviewed schema-changing event.
- Use MongoDB **document validation** where it helps enforce required fields and basic types. Use application-level validation for business rules.
- Prefer additive, backward-compatible changes: deploy code that can read old and new shapes, migrate existing documents, then remove old fields in a later release. Record migration status and make migrations observable and safely repeatable where practical.
- Store a schema version on documents only where it helps with genuinely different document shapes. Keep the migration ledger as the source of migration history; avoid a single global version number that forces unrelated documents to migrate together.
- Represent money with an explicit currency and exact arithmetic. Use integer minor units where the currency rules allow it; use decimal arithmetic for calculations that need fractional precision. Define and test rounding rules rather than relying on binary floating point.
- Model corrections explicitly. A refund should link to the original transaction; salary tax and insurance deductions should be represented as income components or pay-statement details; loan payments should distinguish principal and interest.
- Use idempotency keys for repeatable writes and audit records for sensitive changes. Define transaction boundaries and consistency requirements before implementing multi-document financial operations.

**Key design risk:** multi-document operations and concurrent updates need deliberate handling. Use MongoDB transactions when the operation requires atomic updates, and make local and production database topology compatible with that requirement.

## 4. Identity, permissions, and security

Keycloak owns authentication, user lifecycle, and global role assignment. Start with
`fintrack-admin` and `fintrack-viewer` roles and seed local users from a version-controlled realm
import. The application still owns authorization policy and enforcement.

The initial Auth.js OIDC integration, local sign-in flow, and server-enforced global admin/viewer
capabilities are implemented. Account-scoped sharing and membership management remain future work.

- Map global roles to application capabilities in one server-side authorization policy. Admin can
  manage authorized financial data; viewer is read-only.
- Enforce account ownership and membership in the application data layer. A global Keycloak role
  must not grant access to every account once sharing is introduced; persist account-scoped grants
  in MongoDB using the Keycloak subject and account ID.
- Validate the token issuer, audience, expiry, and required claims. Enforce account ownership and tenant scope in server-side data access, not only in the UI.
- Use Authorization Code with PKCE for the browser client. Keep Keycloak admin credentials out of
  the browser; use a least-privilege server-side service account if an in-app user administration
  feature is added.
- Keep secrets in environment-specific secret stores; never commit local credentials or include them in browser bundles.
- Validate and normalize user input on the server. Apply rate limits to authentication-adjacent and expensive endpoints.
- Treat receipts and bills as untrusted uploads: enforce file size and type limits, use private buckets, avoid public object URLs, and provide short-lived signed access when needed.
- Redact tokens, account numbers, receipt contents, and other sensitive data from logs and traces.

Before production, define retention, export, backup, restore, and account deletion expectations. Financial records and uploaded documents need clear lifecycle rules.

## 5. S3-compatible storage and future bill extraction

MinIO Community Edition is no longer maintained, so keep the application storage interface S3
compatible and treat the pinned MinIO image as development-only. Select a maintained production
server before storing valuable receipts or supporting documents. Define bucket policy, encryption
configuration, upload limits, lifecycle rules, and backup strategy before storing real data. Keep
object metadata and ownership references in MongoDB; avoid putting large document contents inside
finance records.

For future AI extraction:

1. Store the source document privately and record its owner, type, hash, and processing status.
2. Process it asynchronously with a job that can retry safely.
3. Store extracted values with confidence and source references.
4. Require user review before extracted data becomes a confirmed financial transaction.
5. Keep model/provider credentials server-side and redact sensitive content from routine observability data.

This preserves a clear boundary between an uploaded document, an automated suggestion, and a user-approved financial record.

## 6. Logging and OpenTelemetry

Add observability early, but keep it lightweight and configurable.

- Use the server-only Pino logger with JSON output, centralized redaction, and optional active-span
  correlation fields. Initialize/export OpenTelemetry SDK spans when server routes and workers are
  introduced; the API package alone does not emit telemetry.
- Emit structured JSON logs with UTC timestamp, severity, service name/version, environment,
  request ID, event name, outcome, and HTTP route/status/duration where relevant. Correlate
  `trace_id` and `span_id` with active OpenTelemetry spans.
- Use consistent log levels and redact sensitive fields centrally.
- Never log credentials, tokens, financial amounts, raw request bodies, or receipt contents. Keep
  security audit records separate from operational logs.
- Support OpenTelemetry traces and metrics behind configuration so local development works without an external collector.
- Propagate trace context across HTTP requests and background jobs.
- Track operational signals such as request failures and latency, migration status, job retries, and object-storage failures.
- Add dashboards and alerts when deployment environments exist; do not log full financial payloads to make debugging easier.

## 7. Testing strategy

Build a layered test suite as features arrive.

- **Unit:** money arithmetic and rounding, category rules, recurrence date generation, loan schedules, permissions, and migration transformations.
- **Integration:** repositories and indexes against MongoDB; authentication claim handling; MinIO upload and access behavior; transaction and idempotency behavior.
- **End-to-end:** sign-in, add income/expense, create a recurring payment, record a refund, and view a report. Cover responsive layouts and accessible form behavior.
- **Migration checks:** test migrations from representative prior document shapes and verify rollback or recovery procedures where a migration can fail partway.
- **Security checks:** dependency and container scans, authorization tests across users/accounts, upload validation, and checks that secrets or financial data are not exposed in client responses or logs.

Keep CI fast by running focused checks on every PR and broader integration or browser suites in parallel or on a defined schedule when their runtime grows.

## 8. Container build and release flow

Build a production Docker image after the repository checks pass.

- Use a multi-stage build, a minimal runtime image, a non-root user, and health-check support where appropriate.
- Publish versioned Docker Hub tags and a commit-SHA tag. Treat `latest` as a convenience tag, not a deployable version pin.
- Keep Docker Hub credentials in GitHub Actions secrets; publish only from trusted merges or release workflows.
- Configure `RELEASE_PLEASE_TOKEN` so generated release PRs receive CI checks; see [release setup](releasing.md).
- Add image scanning and retain build metadata so a release can be traced to its source commit and changelog.
- Later, the old laptop can pull a pinned version and run it with separately managed secrets, persistent MongoDB and MinIO storage, and a documented upgrade/backup procedure.

## 9. Feature sequence after repository foundations

Once the repo checks and release path are in place:

1. App shell, responsive navigation, design system, and sample-data dashboard.
2. Accounts and categories.
3. Income, expense, and same-currency account transfers (basic append-only ledger implemented;
   payroll statement components remain follow-up work).
4. Linked partial refunds (implemented); transaction corrections remain follow-up work.
5. Recurring income/expense schedules with manual occurrence recording (implemented); push/email
   reminders remain follow-up work.
6. Loans, interest assumptions, and repayment tracking (implemented).
7. Reports and analytics (preset-period cash flow, category breakdowns, refunds, loans, and
   multi-currency summaries implemented); export remains follow-up work.
8. Shared users and fine-grained permissions.
9. Receipt storage and AI-assisted extraction with user review.

Each feature should include its data model, migration, permission rules, form and empty states, tests, and documentation in the same feature sequence.

Accounts and categories are persisted in owner-scoped collections with ordered migration `0001` and
reversible archiving. Transactions add migrations `0002` through `0004`, income and expense entries,
same-currency account transfers, filtered/paginated history, linked partial refunds, and balances
derived from opening balances plus ledger movements, with per-request idempotency. Corrections/void
history and payroll components remain follow-on features. Recurring schedules use migrations `0005`
and `0006`, support income and expenses, and advance only when a user records the due occurrence.
Loans use migration `0007`, owner-scoped loan records, fixed APR estimates or lender-entered
interest, and idempotent repayments that post to the account ledger with separate principal and
interest amounts. The loan page shows balances, payoff progress, estimated payments, and payment
history. Payments must be dated on or after origination and recorded chronologically, and cannot
use a credit-card account as the funding source. Fixed APR applies one monthly estimate per recorded
payment; use statement interest for irregular timing or multiple payments within a period. Loan
payment entries reduce account balances by the full payment amount.

Reports are read-only owner-scoped aggregations over the ledger. They group by currency, separate
income, gross expenses, refunds, net expenses, and loan cash outflows, and show monthly cash flow,
spending by category, and income by category for preset periods. Transfers are excluded and no
exchange-rate conversion is applied. Export remains follow-up work.

## Initial implementation scope

The first repository-hardening milestone should cover tooling, PR/release conventions, CI, local service configuration, and a minimal Docker build. It should not yet introduce finance schemas or production credentials. Before setting branch rules and publishing the image, we’ll need the GitHub repository name/default branch and the Docker Hub namespace/repository; those determine the exact `gh` commands and image tags.
