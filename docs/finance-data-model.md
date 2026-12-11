# Finance data model: accounts and categories

The finance schema introduces owner-scoped accounts, transaction categories, and a transaction
ledger. MongoDB collections are created through the ordered `schema_migrations` ledger; startup does
not silently rewrite financial documents.

## Identity boundary

Every record stores `ownerId`, the verified Keycloak subject (`sub`) from the server-side Auth.js
session. Keycloak owns identity and global role assignment; the server maps `fintrack-admin` and
`fintrack-viewer` to application capabilities. Finance API access fails closed if authentication is
not configured, and client-supplied owner IDs are never trusted. Account-scoped sharing is not yet
implemented; global roles currently apply only to the authenticated owner's records.

## Accounts (`schemaVersion: 1`)

- `ownerId`, `name`, and `normalizedName` scope and uniquely identify an account for its owner.
- `type` is one of checking, savings, cash, credit card, investment, or other.
- `currency` is an uppercase ISO currency code. The current UI offers USD, CAD, EUR, GBP, INR, and
  JPY; adding currencies requires validating their minor-unit exponent and formatting behavior.
- `openingBalanceMinorUnits` is a safe integer in the account currency's minor unit. Overdrafts and
  credit-card amounts owed are stored as negative balances; the form asks for the positive amount owed
  for credit cards.
- `archived`, `createdAt`, and `updatedAt` support reversible retirement and audit-friendly ordering.

Indexes enforce a unique normalized account name per owner and support active-account listing. The
opening balance is immutable after account creation. The current balance is calculated from the
opening balance and ledger movements. Reports must group balances by currency instead of adding unlike
currencies.

## Categories (`schemaVersion: 1`)

- `ownerId`, `name`, `normalizedName`, and `type` identify the category. `type` is `income` or
  `expense`; the unique index permits the same label once in each direction.
- `icon` and `color` come from server-side allowlists, so arbitrary markup or CSS cannot enter the UI.
- `isDefault` marks the standard categories seeded idempotently for each owner, including salary,
  stock compensation, housing, internet, shared household supplies, utilities, health insurance,
  retirement contributions, transportation, and recurring subscriptions. Defaults can be
  renamed or archived, but are never hard-deleted.
- Migration `0008-default-category-identifiers` assigns stable `defaultKey` values to seeded
  categories. Renaming a default preserves its identity, so later category seeding will not
  recreate its original label.
- `archived`, `createdAt`, and `updatedAt` support reversible retirement while preserving future
  transaction references.
- A category can be renamed or restyled after use, but its income/expense type is immutable once a
  transaction or recurring schedule references it. Create a correctly typed category for future
  activity instead of changing the meaning of historical data.

## Transactions (`schemaVersion: 1`)

- Migration `0002-transaction-ledger` adds an owner-scoped `transactions` collection with indexes for
  newest-first history and account activity. Migration `0003-transaction-idempotency` adds a unique
  per-owner request key and backfills any legacy entries before enforcing it. Migration
  `0004-linked-refunds` adds refund linkage and the original expense's refunded amount counter.
- Income, expense, transfer, and refund are distinct transaction types. Amounts are always positive integer
  minor units; type determines how the entry affects balances.
- Income and expense entries reference an active account and an active category owned by the same
  principal. Category type must match the transaction type.
- A transfer references two different active accounts owned by the same principal and currently
  requires the same currency. It is stored once, debits its source account, credits its destination,
  and does not count as income or spending.
- A refund is an append-only entry linked to an existing expense. Partial refunds are allowed, but
  the total cannot exceed the original expense. The write atomically reserves the refundable amount
  and inserts the refund in a MongoDB transaction, so concurrent requests cannot over-refund. The
  refund credits an active same-currency account and inherits the original expense category so
  reporting can subtract refunded amounts from spending. A refund date cannot precede the purchase
  date. Posted transactions and refunds cannot be future-dated. Repeated requests use owner-scoped
  idempotency keys.
- Transactions carry a UTC calendar date, description, optional note, inherited account currency, and
  schema version. Create requests carry an idempotency key so retries do not create duplicate ledger
  entries. List results are owner-scoped, filterable, and paginated at 25 entries per page.
- Entries are currently append-only. Correction/void history and payroll statement components are
  follow-on work. Until payroll components exist, use the net paycheck as income or
  record gross pay and deductions as separate entries consistently to avoid double counting.

## Recurring schedules (`schemaVersion: 1`)

- Migration `0005-recurring-schedules` creates owner-scoped recurring schedules and adds nullable
  schedule linkage and due-occurrence date fields to transactions. Existing transactions are
  backfilled with null links. Migration `0006-recurring-schedule-idempotency` backfills request keys
  for schedules that predate schedule-creation idempotency and enforces a unique per-owner key.
- Schedules represent recurring income or expense entries, with an account, matching category,
  positive amount in the account currency, cadence, first due date, next due date, and active/paused
  state. Transfers are excluded because moving money between accounts is not a bill or income event.
- Weekly, biweekly, monthly, quarterly, and yearly cadences are supported. Monthly cadences retain
  their original day when a month is shorter (for example, a January 31 schedule is due February 28
  and then March 31). Yearly schedules retain their original month and day, clamped for leap years.
- A schedule never moves money automatically. The user records each occurrence; the schedule
  advance and transaction insert commit in the same MongoDB transaction. Only a due occurrence can
  be recorded, and the expected due date is checked to prevent duplicate clicks from recording the
  next period accidentally. Idempotency keys protect request retries, and a unique occurrence index
  provides a second duplicate guard.
- The payment date cannot be before the schedule start or earlier than its previous recorded
  payment, and a payment cannot be future-dated.
- Pausing preserves the next due date. Recording is blocked while the linked account or category is
  archived. Due schedules can be recorded one occurrence at a time, which makes overdue periods
  visible rather than silently skipping them.

## Loans and repayments (`schemaVersion: 1`)

- Loans are owner-scoped records with original and outstanding principal, currency, origination and
  next payment dates, loan type, lender, status, and an idempotency key.
- Interest tracking supports fixed APR estimates and manual lender-statement interest. A fixed APR
  payment applies one monthly interest estimate per recorded payment; use manual mode when timing,
  compounding, or multiple payments within a period must match the lender statement.
- Repayments are append-only ledger entries that split principal and interest. The full payment is
  debited from an active same-currency non-credit-card account. Principal cannot exceed the remaining
  balance; payoff updates the loan status in the same MongoDB transaction as the ledger insert.
- Payment dates must be on or after origination, cannot be in the future, and must be recorded in
  chronological order. Idempotency keys protect retries and the loan balance update is atomic.

## Reports and analytics

- Reports are read-only server-side aggregations over owner-scoped ledger entries for this month,
  the trailing three months, the trailing twelve months, or year to date.
- Results are grouped by currency. Transfers are excluded from income and outflows; refunds reduce
  spending and increase cash flow; loan repayments are shown as a separate full cash outflow with
  principal and interest breakdowns. Active account balances are grouped by currency without
  exchange-rate conversion.
- Monthly cash flow, spending by category net of refunds, and income by category are derived from
  posted transactions. No analytics collection or denormalized reporting cache is used.

## Migration and compatibility policy

Migrations `0001-accounts-and-categories` and `0002-transaction-ledger` create MongoDB document
validators and indexes, then record their application in `schema_migrations`. Documents carry their
own `schemaVersion` so unrelated collections can evolve independently. Future changes should be
additive and use a new ordered migration; deploy readers that tolerate old and new shapes before
migrating existing data.

Money stays in integer minor units; display formatting is separate. Never use binary floating point
for arithmetic or sum balances across currencies. Keep transaction, refund, and loan records as
separate ledger events rather than mutating an account's opening balance after activity begins.

## Current limitations

- Keycloak-backed sign-in and global admin/viewer enforcement are implemented. Account-scoped
  sharing and membership grants are not implemented yet.
- Records created under the former `local-development-user` identity are not reassigned
  automatically. A deliberate migration is required before those records can be read by a Keycloak
  user; never claim legacy records for the first account that signs in.
- Accounts support archive/restore. Their current balance is derived from the opening balance and
  transactions; opening balances are not edited after account creation.
- Transactions, refunds, recurring occurrences, and loan payments are append-only. Correction and
  void history, payroll statement components, and export remain follow-on features. Reports use
  posted ledger activity only and do not convert between currencies.
