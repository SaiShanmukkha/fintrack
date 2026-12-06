# Contributing

## Before opening a pull request

1. Keep the change focused and update documentation for behavior or configuration changes.
2. Use a Conventional Commit subject, for example `feat(transactions): add refund support`.
3. Run the checks that apply to the change: lint, typecheck, formatting, unit tests, integration
   tests, E2E tests, and production build.
4. Update tests in the same change as the behavior they cover.
5. Complete the pull request template, including data migration, security, and rollout impact.

Do not commit credentials, real financial data, or exported customer records. Never put sensitive
values in test fixtures, screenshots, logs, or CI artifacts.

## Commit conventions

Commit subjects use `type(scope): summary`. Supported types include `feat`, `fix`, `docs`, `style`,
`refactor`, `perf`, `test`, `build`, `ci`, and `chore`. A `!` after the type or scope marks a breaking
change; describe the impact in the commit body.

## Release process

Release Please groups eligible commits on `main` into a release PR. Review its package version and
generated changelog like any other PR. Merging it creates a GitHub release and, when Docker Hub
secrets are configured, publishes the corresponding container image.
