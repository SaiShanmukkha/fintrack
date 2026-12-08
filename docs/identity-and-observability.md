# Identity, authorization, and telemetry

## Who owns what

Use Keycloak for authentication and identity administration. Keycloak stores users, credentials,
sessions, OAuth clients, and the user's global FinTrack role. The local realm import seeds the
development users and roles.

Use the FinTrack server for authorization policy and access checks. Auth.js performs the OIDC
Authorization Code flow, validates the provider response, and keeps an encrypted, HTTP-only session
cookie. Keycloak tokens stay on the server. The server maps verified realm role claims to
application capabilities and checks ownership on every request. Hiding a button in the UI is only a
usability choice; the server rejects the operation when the caller lacks permission.

```mermaid
flowchart LR
  Browser -->|Sign in| App[FinTrack server / Auth.js]
  App -->|Authorization Code + PKCE| Keycloak
  Keycloak -->|OIDC response| App
  App -->|Encrypted HTTP-only session cookie| Browser
  App -->|Role policy + owner scope| MongoDB
```

The development realm defines `fintrack-admin` and `fintrack-viewer` as realm roles. They appear in
the `realm_access.roles` claim. The confidential web client uses Authorization Code with PKCE and
has Direct Access Grants disabled. Its audience scope adds `fintrack-api` to the access token
audience for future service integrations. Configure `AUTH_SECRET` with a unique production secret,
set `AUTH_KEYCLOAK_ID`, `AUTH_KEYCLOAK_SECRET`, and `AUTH_KEYCLOAK_ISSUER`, and set
`AUTH_TRUST_HOST=true` only behind a correctly configured trusted reverse proxy. The UI session
contains the subject and recognized roles, but no Keycloak access or refresh token.

| Role              | Application capability                                                                 |
| ----------------- | -------------------------------------------------------------------------------------- |
| `fintrack-admin`  | Create, edit, and delete financial data for accounts the user is authorized to manage. |
| `fintrack-viewer` | Read transactions, accounts, and reports. No financial data mutations.                 |

For the initial personal setup, the realm's admin user has access to the owner's data and the viewer
is read-only. In a shared-account feature, do not treat a global Keycloak role as permission to every
account. Store account membership and account-scoped roles in MongoDB, keyed by Keycloak's stable
`sub` and the account ID; combine those grants with the global role at the server boundary. Keep
account-level grants out of long-lived tokens so changes take effect without waiting for token expiry.

The Keycloak `local-admin` bootstrap account manages the identity provider in the `master` realm. It
is separate from FinTrack's `dev-admin` user and must never be used as an application login.
For production, manage users and global role assignments through Keycloak. If FinTrack later offers
an in-app user administration screen, have its server call the Keycloak Admin API with a dedicated,
least-privilege service account; never expose an admin credential to the browser.

## Structured logs

Keycloak's development container writes JSON logs in ECS format and enables MDC context. This keeps
local console output machine-readable and lets log collectors parse severity, service, timestamp,
realm, and client fields consistently.

FinTrack server code should use the server-only Pino logger in `src/lib/logger.ts`. It emits
structured JSON with these fields where available and redacts credential, email, and financial
fields by default:

- `timestamp` in UTC, `severity_text`, `service.name`, `service.version`, and
  `deployment.environment`
- `trace_id`, `span_id`, `trace_flags`, and a separate `request_id`
- `event.name`, `http.request.method`, templated `http.route`,
  `http.response.status_code`, and `duration_ms`
- `error.type` and a stack trace for unexpected server errors
- A pseudonymous Keycloak subject (`user.sub`) only when needed to investigate authorization or
  audit events

Set verbosity through `LOG_LEVEL`; use `debug` for local diagnostics, `info` for normal lifecycle events, `warn` for rejected or
recoverable conditions, and `error` for failed operations. Do not log passwords, access or refresh
tokens, cookies, authorization headers, request bodies, receipt contents, or financial amounts. Do
not use raw URLs with query strings as route fields. Redact sensitive keys centrally.

Keep the security audit trail separate from operational logs. Audit records should capture the
actor subject, action, resource type and ID, outcome, timestamp, and request ID. They should not copy
financial payloads into logs.

## OpenTelemetry

The logger already checks for an active OpenTelemetry span and adds `trace_id`, `span_id`, and
`trace_flags` to each record. The OpenTelemetry API alone does not create or export spans. Once server
routes and background jobs exist, initialize the SDK from the Next.js instrumentation entry point,
use W3C trace context across HTTP and job boundaries, and configure the OTLP endpoint at runtime. Use
`service.name=fintrack-web`; do not bake collector URLs or credentials into the client bundle. A
local collector can be added as an optional Compose profile when there is application telemetry to
inspect.

Keycloak can export traces; its OpenTelemetry log and metrics exporters are currently documented as
preview/experimental features. Keep its structured JSON console logs enabled by default and enable
OTel export only after selecting a collector and checking the Keycloak feature's support status.
