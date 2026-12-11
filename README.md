<div align="center">
  <img src="public/brand-mark.webp" alt="FinTrack" width="72" height="72" />
  <h1>FinTrack</h1>
  <p><strong>Personal finance, in focus.</strong></p>
  <p>
    A calm, privacy-first personal finance tracker built for exact accounting, multi-currency clarity,
    and real-world money workflows — accounts, categories, ledger transactions, linked refunds,
    recurring schedules, loan amortization, and analytics.
  </p>

  <p>
    <a href="https://github.com/SaiShanmukkha/fintrack/actions/workflows/ci.yml">
      <img src="https://github.com/SaiShanmukkha/fintrack/actions/workflows/ci.yml/badge.svg" alt="CI" />
    </a>
    <a href="https://github.com/SaiShanmukkha/fintrack/releases">
      <img src="https://img.shields.io/badge/version-0.6.0-14805e?style=flat" alt="Version 0.6.0" />
    </a>
    <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-6-3178c6?logo=typescript&logoColor=white" alt="TypeScript 6" />
    <img src="https://img.shields.io/badge/MongoDB-Replica%20Set-00684a?logo=mongodb&logoColor=white" alt="MongoDB" />
    <img src="https://img.shields.io/badge/Keycloak-OIDC%20%2B%20PKCE-4d4d4d?logo=keycloak&logoColor=white" alt="Keycloak" />
  </p>
</div>

---

## Why FinTrack?

Most finance trackers either blur currencies together, rely on floating-point math, or lock your ledger inside a third-party cloud. FinTrack is designed from the ground up as a **long-lived, self-hostable modular monolith**:

- **Exact minor-unit accounting** — Every monetary amount is stored in integer minor units with explicit currency codes. No binary floating-point drift.
- **Strict multi-currency isolation** — USD, EUR, GBP, INR, CAD, JPY, and more stay cleanly separated in balances, summaries, and reports with zero silent FX assumptions.
- **Explicit financial corrections** — Refunds link back to their original expense and reduce category spending automatically; transfers move funds between same-currency accounts without distorting income or spending.
- **Principal vs. interest loan clarity** — Track fixed-APR estimates or statement-based manual interest splits while keeping cash account balances synchronized.
- **Zero-trust server enforcement** — Keycloak OIDC (Authorization Code + PKCE) handles identity, while every API route enforces owner scoping and `fintrack-admin` / `fintrack-viewer` capabilities server-side.
- **Calm, responsive experience** — Light and dark themes with zero-flicker reload, collapsible animated sidebar, overview privacy mode (`Hide amounts`), and full mobile navigation.

---

## What's Inside

| Module                        | Capabilities                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Overview Dashboard**        | Personalized monthly summary, net worth by currency, spending breakdown, recent activity, upcoming bills, and privacy toggle   |
| **Accounts**                  | Checking, savings, cash, credit cards, and investments with opening balances, live ledger balances, and archive/restore toggle |
| **Categories**                | Curated income & expense defaults plus custom icons, colors, inline editing, and archive/restore toggle                        |
| **Transactions & Refunds**    | Income, expenses, same-currency transfers, linked partial/full refunds, idempotency keys, search, and collapsible filters      |
| **Recurring Schedules**       | Weekly, biweekly, monthly, quarterly, and yearly schedules with manual one-click recording and pause/resume controls           |
| **Loans**                     | Fixed-APR or statement-based interest tracking, payoff progress bars, payment history, and automatic cash account deductions   |
| **Reports & Analytics**       | Multi-currency cash-flow tables, net spending by category (net of refunds), income sources, and flexible reporting periods     |
| **Settings & Identity Admin** | Local theme & balance-privacy preferences plus a separate least-privilege `/admin` console for Keycloak user provisioning      |

---

## Architecture at a Glance

```mermaid
flowchart LR
  User["Browser (Next.js App Router)"] --> App["FinTrack Web & API<br/>Next.js 16 · Auth.js v5 · RBAC"]
  App --> Mongo["MongoDB Replica Set<br/>Transactions & Ordered Migrations"]
  App --> KC["Keycloak OIDC (PKCE)<br/>fintrack-admin / fintrack-viewer"]
  KC --> PG["PostgreSQL<br/>Keycloak Store"]
  App -. "S3-compatible interface" .-> S3["Local Object Storage<br/>(MinIO Dev Target)"]
  App --> Obs["Structured Logs & Traces<br/>Pino (Redacted) · OpenTelemetry"]
```

---

## Tech Stack

| Layer               | Technology                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| **Framework & UI**  | Next.js 16.5 (App Router, Turbopack, Cache Components, React Compiler), React 19, Tailwind CSS v4   |
| **Language**        | TypeScript 6 (strict mode)                                                                          |
| **Database**        | MongoDB 7 (single-node replica set for ACID multi-document transactions + ordered migration ledger) |
| **Identity & Auth** | Keycloak + Auth.js v5 (confidential server-side OIDC client with PKCE & separate admin client)      |
| **Testing**         | Vitest (unit + MongoDB integration) & Playwright (end-to-end Chromium suite)                        |
| **Observability**   | Pino structured JSON logging with sensitive-field redaction & OpenTelemetry API                     |
| **Delivery**        | GitHub Actions CI, SonarQube Cloud, Dependabot, Release Please, and standalone Docker builds        |

---

## Quick Start

### Prerequisites

- **Node.js 24+** (see [`.nvmrc`](.nvmrc)) & **npm 10+**
- **Docker** with the Compose plugin

### 1. Install & configure environment

```sh
npm ci
cp .env.example .env
cp .env.local.example .env.local
```

> [!IMPORTANT]
> Compose reads `.env` and Next.js reads `.env.local` (both are git-ignored). Replace all example credentials before starting services, never reuse local secrets in deployed environments, and keep `FINTRACK_WEB_CLIENT_SECRET` (`.env`) identical to `AUTH_KEYCLOAK_SECRET` (`.env.local`).

### 2. Start local infrastructure & run the app

```sh
docker compose up -d
npm run dev
```

All local containers bind strictly to loopback (`127.0.0.1`):

| Service                    | Local Address                                                             | Notes                                                  |
| -------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| **FinTrack App**           | http://localhost:3000                                                     | Next.js dev server                                     |
| **Keycloak Admin**         | http://localhost:8080                                                     | Seeded `fintrack` realm (console login: `local-admin`) |
| **MongoDB**                | `mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true` | 1-member replica set                                   |
| **Object Storage API**     | http://localhost:9000                                                     | S3-compatible local dev endpoint                       |
| **Object Storage Console** | http://localhost:9001                                                     | Local bucket browser                                   |

### 3. Sign in locally

On first startup, Keycloak imports [`docker/keycloak/realm/fintrack-realm.json`](docker/keycloak/realm/fintrack-realm.json) with two application accounts (passwords configured via `FINTRACK_ADMIN_PASSWORD` and `FINTRACK_VIEWER_PASSWORD` in `.env`):

- **`dev-admin`** (`fintrack-admin`) — full read/write access to their own finance workspace.
- **`dev-viewer`** (`fintrack-viewer`) — read-only access enforced by every server API.

Stop services anytime with `docker compose down` (add `-v` only if you want to wipe local volumes).

<details>
<summary><strong>Operational notes: Keycloak realm upgrades &amp; local MinIO storage</strong></summary>

- **Recreating the local Keycloak realm:** Keycloak imports a realm only when it does not already exist. If upgrading from an older local realm configuration, stop Compose and remove only the `fintrack_keycloak-postgres-data` volume (this deletes local Keycloak users and settings).
- **Owner scoping:** Finance records are scoped to the authenticated Keycloak subject. Shared accounts and per-account memberships are planned future work.
- **MinIO dev container:** MinIO Community Edition is included strictly as a pinned local S3-compatibility target built from source (`go install`) because its upstream [repository is archived](https://github.com/minio/minio) and no longer maintained. Choose a maintained S3-compatible provider for production deployments.

</details>

---

## Quality Checks & Testing

Run the full local quality suite:

```sh
npm run check          # lint + typecheck + format:check + unit tests
npm run build          # production Next.js build
npm run test:e2e:install && npm run test:e2e
```

Run MongoDB integration tests (requires Compose running):

```powershell
# PowerShell
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true'
npm run test:integration
```

```sh
# bash / zsh
MONGODB_URI='mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true' npm run test:integration
```

Husky runs `lint-staged` and Conventional Commit checks locally; GitHub Actions independently enforces lint, typecheck, formatting, unit coverage, MongoDB integration tests, dependency audit, Playwright E2E, container builds, and SonarQube Cloud quality gates on every PR.

---

## Contributing & Releases

- Use **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, and `feat!:` for breaking changes).
- **Release Please** automatically maintains release PRs, `CHANGELOG.md`, version bumps, GitHub Releases, and Docker Hub tags (`version`, commit SHA, and `latest`) plus Docker Scout CVE scanning when `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` secrets are configured.

### Documentation

- [Engineering Roadmap & Plan](docs/plan.md)
- [Finance Data Model & Migration Policy](docs/finance-data-model.md)
- [Identity, RBAC & Observability Guide](docs/identity-and-observability.md)
- [Branch Protection Rules](docs/branch-protection.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
