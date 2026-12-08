# FinTrack

FinTrack is a personal finance tracker being built feature by feature. The engineering roadmap is in
[docs/plan.md](docs/plan.md). It currently supports owner-scoped accounts, categories, transactions,
refunds, recurring schedules, loans, reports, and Keycloak-backed admin/viewer access.

## Requirements

- Node.js 24 (see `.nvmrc`)
- npm 10 or newer
- Docker with the Compose plugin for local MongoDB, Keycloak, its separate PostgreSQL database,
  and object storage

## Local development

```sh
npm ci
cp .env.example .env
cp .env.local.example .env.local
docker compose up -d
npm run dev
```

Compose reads the root `.env`; Next.js reads `.env.local`. Both real files are ignored by Git. The
example values are for disposable local development; replace them before starting services and never
reuse them for a deployed environment. Keep `FINTRACK_WEB_CLIENT_SECRET` in `.env` and
`AUTH_KEYCLOAK_SECRET` in `.env.local` identical. The services bind to loopback only.
MongoDB runs as a one-member replica set so transaction-dependent features can be developed locally.
The integration suite connects through the MongoDB driver and verifies migrations, repositories, and
transaction behavior against an elected primary.

| Service                          | Local address                                                             |
| -------------------------------- | ------------------------------------------------------------------------- |
| App                              | http://localhost:3000                                                     |
| Keycloak admin                   | http://localhost:8080                                                     |
| MongoDB                          | `mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true` |
| S3-compatible object storage API | http://localhost:9000                                                     |
| Object storage console           | http://localhost:9001                                                     |

Compose gives Keycloak its own PostgreSQL database and imports
[`fintrack-realm.json`](docker/keycloak/realm/fintrack-realm.json) on first startup. The realm has a
confidential server-side OIDC client with PKCE, an API audience, and two application roles. Use `dev-admin` and
`dev-viewer` to sign into the FinTrack realm; their local passwords are set by
`FINTRACK_ADMIN_PASSWORD` and `FINTRACK_VIEWER_PASSWORD` in `.env`. The separate `local-admin` account
is only for the Keycloak administration console and is not an application user. Set `AUTH_SECRET`,
`AUTH_KEYCLOAK_ID`, `AUTH_KEYCLOAK_SECRET`, and `AUTH_KEYCLOAK_ISSUER` in `.env.local`; the example
file includes local values. Sign in through the app with either seeded user. Admins can manage
finance records; viewers have read-only access. The server enforces these permissions on every API.

Keycloak imports a realm only when that realm does not already exist. If you are upgrading an
existing local setup from the older public web client, the new confidential client settings will not
apply automatically. To recreate the disposable local realm, stop Compose and remove only the
`fintrack_keycloak-postgres-data` volume; this deletes local Keycloak users and settings. See
[the identity and observability guide](docs/identity-and-observability.md) for the role boundary,
server-side authorization rules, and logging fields.

Finance records persist in MongoDB under the authenticated Keycloak subject. Ordered migrations
create and evolve collections; migrations do not rewrite financial records implicitly. Shared
accounts and account-specific memberships are not implemented yet, so each global role applies only
to the signed-in user's own data. Records created by the former local development identity are not
automatically reassigned to a Keycloak user; they remain in MongoDB but are outside the new user's
scope until deliberately migrated. See [the finance data model](docs/finance-data-model.md).

MinIO Community Edition is included only as a pinned local S3-compatibility target. The upstream
[repository is archived](https://github.com/minio/minio), and its published container image is no
longer anonymously pullable. Compose builds the pinned community release from source using the
upstream-recommended `go install` method; the initial build needs internet access and Go dependencies.
This community release is not maintained, so it is not a production recommendation. Keep the
application storage interface S3-compatible and choose a maintained server before storing valuable
documents.

Stop local services with `docker compose down`. Add `-v` only when you intend to delete local
MongoDB, Keycloak/PostgreSQL, and object-storage data.

## Quality checks

```sh
npm run lint
npm run typecheck
npm run format:check
npm run test:unit
npm run test:e2e:install
npm run test:e2e
npm run build
```

Run the integration suite after starting Compose. In PowerShell, set its database URL first:

```powershell
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true'
npm run test:integration
```

In bash or zsh, use `MONGODB_URI='mongodb://127.0.0.1:27017/fintrack?replicaSet=rs0&directConnection=true' npm run test:integration`.

Husky runs lint-staged and Conventional Commit validation locally. GitHub Actions repeats the
authoritative checks on pull requests, including a production build, MongoDB readiness, browser
smoke coverage, dependency audit, and container build.

## Pull requests and releases

Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, and `feat!:` for breaking
changes). Release Please opens or updates a release PR after qualifying commits reach `main`. Merging
that PR updates `CHANGELOG.md`, versions the package, creates the GitHub release, and publishes
version, commit-SHA, and `latest` Docker Hub tags when `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`
repository secrets are configured. Those secrets also enable Docker Scout CVE scanning; without them,
CI still builds the image but skips the Scout scan and publishing. Create the `fintrack` repository as
public in Docker Hub before the first release image is published.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the PR workflow and
[docs/branch-protection.md](docs/branch-protection.md) for main-branch rules.

The first finance data model, migration policy, and current authentication boundary are documented
in [docs/finance-data-model.md](docs/finance-data-model.md).
