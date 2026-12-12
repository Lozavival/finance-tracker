---
trigger: glob
globs: "**/src/app/data/**, **/src/app/lib/**, **/src/db/**, **/src/server/**, **/electron/**"
description: Pure domain calculations, integer cents math, isolated Dev/Prod SQLite databases, FTS5 search invariants, repository/Zod API contracts, relative imports, and client/server diagnostics logging.
---

# Backend, Database, Domain & Diagnostics Rules

## 1. Domain Logic & Calculations (`src/app/data/`)
- Keep domain engines (installments, credit card statement closing cycles, daily balance forecasting, recurring rules, analytics, search) **pure and decoupled from React components**.
- Implement exact mathematical operations using **integer cents** throughout domain models (e.g., cent-exact split where remainder cents are allocated to the first installment; clamping payment due dates to the end of shorter months).
- Keep production defaults (`src/app/data/defaults/`) clean and decoupled from demo/test data (`src/app/data/fixtures/`). Production default goals start empty (`EMPTY_GOALS_CONFIG`).

## 2. Database Isolation, Schema & Search Invariants (`src/db/`, `src/server/`)
- **Isolated Dev & Prod SQLite Databases**:
  - Development mode (`npm run dev`) persists strictly to `data/finance-tracker.dev.db` (seeded with dev mock fixtures).
  - Production mode (`npm run preview` or `NODE_ENV=production`) persists strictly to `data/finance-tracker.prod.db` (seeded with clean production defaults).
  - Override via environment variables: `DATABASE_PATH` (global override), `DEV_DATABASE_PATH`, or `PROD_DATABASE_PATH`.
  - Legacy Migration: If `data/finance-tracker.dev.db` does not exist but legacy `data/finance-tracker.db` exists, dev automatically checkpoints and copies developer data over, while production starts clean with zero cross-contamination.
- **Search Invariant**: Full-text index `transactions_fts` (FTS5 trigram) is maintained strictly via SQLite triggers in `client.ts` across all insert/update/delete operations. Never write directly to `transactions_fts` from application logic. Text normalization is unified under `foldText` in `src/app/data/search.ts` (mirrored in SQLite via custom deterministic `fold` function). Full-history search is read-only and must never alter `loadedFromDateStr` or client window state.
- **API Validation & Repository Parity**:
  - Validate incoming API payloads via Zod schemas (`src/server/rpcSchemas.ts`) to reject malformed requests with `400 Bad Request` instead of internal server errors.
  - Keep `FinanceRepository` (`src/app/data/repository/types.ts`) symmetric across `SqliteRepository`, `inMemoryRepository`, `httpRepository`, and `serialization.ts`.

## 3. Logging, Error Tracing & Node-Safe Imports
- **Relative Imports in Shared Domain Engines**: Modules in `src/app/data/` imported directly or indirectly by server code (e.g. `currency.ts`, `settings.ts`, `search.ts`) must use relative paths when importing logger utilities (`../lib/logger`), as Node evaluates `vite.config.ts` prior to alias resolution.
- **Client-Side Diagnostics (`src/app/lib/logger.ts`)**:
  - Hierarchical scoped loggers: `logger.child('Namespace')`.
  - Levels: `trace`, `debug`, `info`, `warn`, `error`, `silent` (configurable via `localStorage` key `ft_log_level` or `window.__FT_LOGGER__.setLevel`).
  - Circular Breadcrumb Buffer: Stores the last 300 log entries with timestamps, arguments, and serialized error traces, exportable via `window.__FT_LOGGER__.exportLogs()` or `ErrorFallback` ("Copy Diagnostic Logs" / "Download Log File" via `logger.downloadLogsFile()` / `window.__FT_LOGGER__.downloadLogs()`).
  - Remote Ingestion: Buffers and debounces forwarding `warn` and `error` events to `POST /api/logs` with `keepalive: true` to prevent data loss on page unload without recursive error loops.
  - Global Unhandled Traps: `logger.setupGlobalHandlers()` captures `window.onerror` and `unhandledrejection` events.
  - Zero Silent Failure: Empty catch blocks (`catch () {}` or `.catch(() => {})`) are strictly forbidden. Catch handlers must log errors or warnings with context.
- **Server-Side Diagnostics & Log Files (`src/server/logger.ts`)**:
  - Persistent Log File: Writes all server logs (`debug`, `info`, `warn`, `error`) to disk at `logs/app.log` (configurable via `LOG_FILE_PATH` / `LOG_DIR`), creating directories automatically.
  - Log File Rotation: Automatically rolls over the log file when it exceeds 10 MB, keeping one backup (`app.log.1`) to prevent disk exhaustion.
  - Structured request tracing with millisecond duration metrics: `[api] METHOD /path -> status (durationMs)`.
  - SQLite Transaction Hooks: Atomic transactions must log `[tx:begin]`, `[tx:commit]`, and `[tx:rollback]` on error.
  - Payload Validation Warnings: Log full Zod issue details when RPC validation fails.
