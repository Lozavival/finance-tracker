# Correctness, State, Security & Performance

Go beyond `AGENTS.md` checklists: actively hunt for subtle logic flaws, temporal/concurrency hazards, runtime type-safety holes, security vulnerabilities, and performance or resource leaks.

---

## 1. Logic Flaws & Corner Cases

Check every modified calculation, predicate, loop, and branch adversarially:

- **Numeric boundaries**: `0`, `-0`, negative values, `NaN`, `Infinity`, `Number.MAX_SAFE_INTEGER`, and division by zero (e.g., `0%` budget targets, `0` installments, empty totals).
- **Falsy vs. nullish traps**: Flag `!value` or `value || fallback` where `0`, `""`, or `false` is a legitimate value (use `value == null` or `??`).
- **Off-by-one & interval boundaries**:
  - Inclusive vs. exclusive date ranges (`from <= date <= to` vs `< to`).
  - Windowed loading vs. historical rollups (`historicalRollups` + `loadedFromDate`): verify transactions on the exact cutoff day are neither double-counted nor dropped.
  - Statement closing day boundaries (`day === closingDay`) and pagination limits (`limit`, `offset`).
- **Collection & mutation traps**: Empty arrays (`[]`), single-element arrays, duplicate IDs, missing map keys, and in-place mutations (`arr.sort()`, `arr.reverse()`, `arr.splice()`) on React state, props, or shared fixtures.
- **State-machine & illegal transitions**: What happens if the user edits one leg of a transfer, changes an account's currency after transactions exist, edits a settled/paid statement, deletes an account with active recurring rules or pending deferred deletes, or triggers an action on a stale entity ID?
- **String & Unicode edge cases**: Case-folding, diacritics (`foldText`), leading/trailing whitespace, empty-after-trim inputs, emojis/surrogate pairs in length checks, and locale-specific decimal/thousands separators.

---

## 2. Fintech Math, Calendar Dates & Multi-Currency

- **Integer cents invariant**: All monetary values (`value`, balances, limits, goals, converted totals) must remain integer cents (`Number.isInteger(cents)`). Flag floating-point arithmetic (`Math.round(x * 100) / 100`, `.toFixed(2)` in math) outside UI display formatters in `src/app/data/currency.ts`.
- **Cent-exact conservation**: Installment splits (`buildInstallments`), transfers, and proportional allocations must conserve total value ($\sum \text{parts} \equiv \text{total}$) with deterministic remainder allocation.
- **Multi-currency corner cases**: Check conversion direction (e.g., `BRL <-> USD`), missing/stale/zero/negative exchange rates, rounding drift when summing converted items vs converting the sum, and mixed-currency transfer legs.
- **Timezone, DST & calendar traps**:
  - Never use `new Date("YYYY-MM-DD")` or `date.toISOString().slice(0, 10)` for local calendar logic. Use `parseLocalDate` and `toLocalDateString` (`src/app/data/dates.ts`).
  - Check **DST transitions** (23-hour and 25-hour days break `diffMs / 86_400_000` day arithmetic—use calendar-day math or `Math.round`).
  - Check **leap years** (Feb 29 -> Feb 28 in non-leap years), 30-day month clamping (Jan 31 -> Feb 28/29 -> Apr 30), and **cross-year boundaries** (Dec -> Jan in credit card statements and recurring rules).
  - Check **midnight rollover**: values cached via `useMemo(() => getToday(), [])` can become stale if the desktop app stays open across midnight.

---

## 3. Async, Concurrency & State Hazards

- **Stale closures & out-of-order async responses**:
  - `useEffect` fetches, debounced searches (`useTransactionSearch`), live FX fetches, and update checks must cancel or ignore stale responses (`AbortController` or monotonic request ID) so an older slow response cannot overwrite a newer result.
  - Overlapping mutations (Mutation A starts -> Mutation B finishes -> Mutation A finishes late) must not clobber newer state.
- **Double-submit & idempotency**: Financial mutation buttons (save transaction, transfer, pay statement, delete) must guard against rapid double-clicks or repeated `Enter` presses while in flight. Consider what happens if a mutation times out on the client after succeeding on the server.
- **Deferred deletions, undo & unload races**:
  - Check interactions between pending undo timers (`pendingDeletesRef`), workspace reloads, and related edits (e.g., deleting a transaction then editing its account before the undo window expires).
  - Flush handlers on `pagehide`/`beforeunload` must account for browser request cancellation (e.g., `keepalive: true` where supported) so deferred deletes are not silently dropped on tab/window close.
- **Optimistic update vs. rollback integrity**: If client state updates optimistically, verify failure rolls back accurately and triggers `reportSyncError` rather than leaving client state diverged from SQLite.
- **Effect & listener lifecycle**: Every `addEventListener`, `setInterval`, `setTimeout`, `AbortController`, and Electron IPC listener must clean up properly on unmount and remain safe under **React 18 StrictMode** double-invocation in dev.
- **Storage backward compatibility**: Guard `localStorage`/`sessionStorage` with `try/catch`, and validate parsed JSON shapes so older/corrupted persisted payloads degrade safely instead of crashing startup.

---

## 4. TypeScript & Runtime Type-Safety Traps

Even with `strict: true` and `no any`, runtime bugs slip through:

- **Unsafe casts & assertions**: Flag `as SomeType`, `as unknown as T`, and non-null assertions (`!`) that bypass compiler checks on external data (`JSON.parse`, `localStorage`, HTTP responses, query params, array lookups).
- **Non-exhaustive switches**: Discriminated union switches (`kind`, `type`, `action`, `status`) should include an exhaustive `never` check so adding a new union member fails at compile time instead of silently falling through.
- **Prototype-unsafe dictionary lookups**: Using `obj[userKey]` on plain objects `{}` can collide with `toString`, `constructor`, or `__proto__`. Prefer `Map` or `Object.hasOwn(obj, key)` when indexing by user-supplied or dynamic strings.
- **Hidden side effects & temporal coupling**: Flag functions that look pure (getters, selectors, mappers) but mutate shared state, or APIs that silently break unless callers invoke methods in an undocumented order.

---

## 5. Security & Trust Boundaries

Audit every boundary where untrusted input, external networks, filesystems, or OS APIs are crossed:

- **Electron desktop hardening (`electron/`)**:
  - `BrowserWindow` `webPreferences` must enforce `contextIsolation: true`, `nodeIntegration: false`, and minimal preload exposure.
  - `shell.openExternal(url)` must validate an explicit protocol allowlist (`https:` / `http:` only—never `file:`, `javascript:`, `data:`, or unvalidated URLs from external APIs like GitHub Releases `html_url`).
  - **Path traversal**: Never validate static file containment with `filePath.startsWith(resolvedDistDir)` alone—`/app/dist-secret` matches `/app/dist`. Require `filePath === resolvedDistDir || filePath.startsWith(resolvedDistDir + path.sep)` (or `path.relative` not starting with `..`), handle URL-decoding (`%2e%2e`) safely, and reject null bytes (`\0`).
  - **Command execution**: Any `spawnSync`/`execFile` call (e.g., `gsettings`) must pass argument arrays without `shell: true`, enforce a `timeout`, and never interpolate user input.
- **Localhost HTTP API security**:
  - Embedded server must bind strictly to `127.0.0.1` (never `0.0.0.0`).
  - Watch for **CSRF / DNS rebinding** risks on state-mutating `/api/*` endpoints (validate `Origin`/`Host` headers when exposed on loopback, avoid `GET` endpoints with side effects).
- **Injection & untrusted data**:
  - SQL & FTS5: Always parameterize queries (`?` / Drizzle builders); never interpolate raw strings into `sql.raw(...)` or raw FTS5 `MATCH` queries without escaping/tokenization.
  - External APIs (exchange rates, GitHub Releases): Treat responses as untrusted—enforce fetch timeouts, validate response shapes/types/URLs before using or rendering them.
  - XSS & ReDoS: Flag `dangerouslySetInnerHTML`, unsanitized `href`/`src`, and nested-quantifier regexes run on user input.
- **Resource exhaustion / DoS**:
  - Validate upper and lower bounds on numeric query/RPC params (`windowDays`, `limit`, installment count, page size) and array/string lengths in Zod schemas (`.min()`, `.max()`).
  - Bound in-memory buffers/caches so long-running sessions cannot grow memory indefinitely.
- **Secrets, PII & dependency hygiene**:
  - Never expose raw stack traces or internal file paths in HTTP 500 responses.
  - Avoid logging sensitive personal/financial payloads unnecessarily in `logs/app.log` or client diagnostic exports.
  - Scrutinize new `package.json` dependencies for maintenance health, bundle size impact, and Electron native-build compatibility (`onlyBuiltDependencies`).

---

## 6. Performance, Memory & Scalability

- **Algorithmic complexity**: Watch for accidental $O(N^2)$ loops over multi-year transaction histories, daily ledger projections, recurring expansions, or search result grouping.
- **Database & I/O**:
  - Flag N+1 queries inside loops in `SqliteRepository`; prefer batched queries or joins inside a single transaction.
  - Remember `better-sqlite3` is **synchronous**—heavy unindexed scans or giant loops block the Node/Electron server event loop.
- **React rendering & memory**:
  - Flag unstable inline objects/functions passed into broad Context providers (`FinanceContext`, `SettingsContext`, `NotificationsContext`).
  - Watch for heavy derived calculations running on every keystroke or unrelated state tick without memoization.
  - Watch for unbounded `Map`/`Set`/ref caches, uncleaned timers/listeners, or circular imports across `data/`, `state/`, `components/`, and `features/`.
