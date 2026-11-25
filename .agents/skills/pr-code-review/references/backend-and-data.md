# Backend, Database, Domain & Electron Integrity

Use this checklist whenever changes touch `src/server/`, `src/db/`, `src/app/data/`, `src/app/data/repository/`, or `electron/`.

---

## 1. Database Schema, DDL Parity & Existing-DB Migrations (`src/db/`)

- **Drizzle & SQLite DDL lockstep**: Every table, column, type, default, constraint, and index in `src/db/schema.ts` must match `SCHEMA_DDL` (`CREATE TABLE IF NOT EXISTS ...`) in `src/db/client.ts` 100%.
- **Existing database upgrade safety (Critical)**: `CREATE TABLE IF NOT EXISTS` does **not** alter existing user SQLite files (`finance-tracker.dev.db`, `finance-tracker.prod.db`). Whenever a column, constraint, index, or trigger changes:
  - Verify `client.ts` includes idempotent migration logic (e.g., `PRAGMA table_info(...)` check + `ALTER TABLE ... ADD COLUMN ...` and backfill) inside a transaction.
  - Watch for SQLite `ALTER TABLE` traps: adding a `NOT NULL` column to a populated table **fails** without a `DEFAULT`; modifying/dropping constraints or column types requires SQLite's create-copy-swap table-rebuild pattern (with foreign keys carefully verified via `PRAGMA foreign_key_check`).
  - Verify migrations are safe if run multiple times (idempotent) and do not corrupt or drop existing user data.
- **Foreign keys & cascades**:
  - `PRAGMA foreign_keys = ON;` must remain active.
  - Child composition tables (e.g., `account_balances`, `account_payment_methods`, `goal_type_mappings`) use `ON DELETE CASCADE`.
  - Referential guards (e.g., transactions referencing accounts or transaction types) use `ON DELETE RESTRICT`.
- **Indexes & leftmost-prefix order**:
  - Every foreign key and frequent filter (`workspace_id`, `date`, `account_id`, `type_id`, `payment_method_id`, `transfer_id`, `installment_group_id`, `recurring_rule_id`) must have matching indexes in both `schema.ts` and `client.ts`.
  - For composite indexes like `(workspace_id, date)`, remember SQLite can only use them for leftmost prefixes (`workspace_id` or `workspace_id + date`), not queries filtering on `date` alone.
- **Concurrency & WAL safety**: Check `busy_timeout` / WAL settings and checkpointing when multiple processes or backup/migration steps touch SQLite so `SQLITE_BUSY` errors do not surface unexpectedly.

---

## 2. Transactional Integrity & Workspace Isolation (`src/server/sqliteRepository.ts`)

- **Atomic multi-row/multi-table mutations**: Any operation touching more than one row or table must execute inside `this.conn.sqlite.transaction(() => { ... })`:
  - Transfers (paired incoming & outgoing legs).
  - Installment series creation, editing, or deletion.
  - Recurring rule updates and future transaction cancellations.
  - Category / payment method reassignment before deletion.
  - Account archival or deletion (detaching/cleaning transfers and balances).
- **No side effects inside rollbacks**: Avoid firing external I/O or mutating long-lived in-memory state inside a transaction before it commits.
- **Transaction logging hooks**: Verify `[tx:begin]`, `[tx:commit]`, and `[tx:rollback]` logging is preserved on atomic transactions.
- **Mandatory workspace scoping**: Every `SELECT`, `INSERT`, `UPDATE`, and `DELETE` must filter by `workspaceId`. Unscoped queries or mutations are **Blocker** vulnerabilities.

---

## 3. Search & FTS5 Invariants

- **`transactions_fts` trigger-only maintenance**: Application code must **never** `INSERT`, `UPDATE`, or `DELETE` directly on `transactions_fts`. Only SQLite triggers in `client.ts` may maintain it.
- **Normalization parity**: `foldText` in `src/app/data/search.ts` and the custom SQLite `fold` function registered in `client.ts` must remain semantically identical.
- **Read-only search guarantee**: Full-history search (`/api/transactions/search` and `useTransactionSearch`) must remain strictly read-only and never mutate `loadedFromDateStr` or client window state.
- **FTS5 query safety**: Verify special FTS5 syntax characters (`"`, `*`, `NEAR`, `OR`, `NOT`, `-`, parentheses) in user search input cannot cause SQLite syntax errors or unexpected operator injection.

---

## 4. API Contracts, Zod Validation & HTTP Semantics (`src/server/`)

- **Edge validation & bounds**:
  - Every RPC payload and query string must be parsed via Zod schemas in `src/server/rpcSchemas.ts` before reaching repositories or domain logic.
  - Prefer discriminated unions for polymorphic payloads (`single`, `transfer`, `installments`, `recurring`).
  - Enforce explicit bounds (`.min()`, `.max()`, `.int()`, `.finite()`) on counts, limits, `windowDays`, monetary cent amounts, strings, and arrays to prevent invalid states and memory DoS.
- **HTTP status code semantics**:
  - `200 OK`: Valid read or mutation.
  - `400 Bad Request`: Zod / input validation error (return structured issue details, log validation warning).
  - `404 Not Found`: Missing workspace or entity.
  - `409 Conflict`: Domain invariant violation (deleting system entity, deleting in-use entity without reassignment).
  - `413 Payload Too Large`: Streaming body size exceeds `MAX_BODY_BYTES` (`1024 * 1024`).
  - `500 Internal Server Error`: Unexpected failures only (never leak raw internals/stack traces to response).
- **HTTP stream & response lifecycle**:
  - Streaming body parsers must reject oversized payloads cleanly without leaving dangling listeners or triggering double-response writes (`res.headersSent` guard).
  - Malformed JSON must return `400` cleanly without crashing the server.
  - Static file streams (`fs.createReadStream(filePath).pipe(res)`) must attach an `'error'` handler on the read stream so missing/unreadable files do not crash the Node/Electron process with an unhandled error event.
  - Verify structured request tracing `[api] METHOD /path -> status (durationMs)` covers all routes (including search/logs/error paths).

---

## 5. Repository & Serialization Parity (`src/app/data/repository/`)

- **Single contract**: Changes to `FinanceRepository` (`src/app/data/repository/types.ts`) must be implemented symmetrically in:
  - `SqliteRepository` (`src/server/sqliteRepository.ts`)
  - `inMemoryRepository` (`src/app/data/repository/inMemoryRepository.ts`)
  - `httpRepository` (client adapter)
- **Identical query & error semantics**: Date range filtering, currency/account scoping, sorting, and conflict errors must match between SQLite and in-memory implementations so unit/integration tests accurately mirror production.
- **Pure serialization boundary**: Wire DTO <-> domain entity conversions (`Date` vs `YYYY-MM-DD`/ISO strings) belong exclusively in `src/app/data/repository/serialization.ts` and must be lossless/bijective.

---

## 6. Environment Isolation, Diagnostics & Electron Lifecycle

- **Dev vs. Prod isolation**:
  - Dev (`vite dev`, unpackaged `electron:dev`) uses `data/finance-tracker.dev.db` seeded with dev fixtures.
  - Prod (`vite preview`, `NODE_ENV=production`, packaged Electron) uses `data/finance-tracker.prod.db` seeded with clean defaults (`EMPTY_GOALS_CONFIG`, zero balances).
  - Never import `src/app/data/fixtures/`, `SEEDED_*`, or `DEV_*` into production runtime or seed paths.
- **Node-safe relative imports in shared domain engines**: Modules inside `src/app/data/` imported directly or indirectly by server/Electron code (e.g., `currency.ts`, `settings.ts`, `search.ts`) must use relative paths (`../lib/logger`) rather than `@/` aliases, because Node evaluates `vite.config.ts` prior to Vite alias resolution.
- **Zero silent failures**: No empty `catch {}` or `.catch(() => {})`. Log errors with structured context (`serverLogger?.error(...)` / `logger.error(...)`) and propagate failures cleanly so the client triggers `reportSyncError`.
- **Electron lifecycle & build (`electron/`)**:
  - Verify `npm run build:electron` succeeds whenever `electron/` or shared startup modules change.
  - Check graceful HTTP server & SQLite connection shutdown on app quit, port-collision retry bounds, window lifecycle (`isDestroyed()` checks before `webContents.send`), and log rotation (`logs/app.log`, 10 MB rollover).
