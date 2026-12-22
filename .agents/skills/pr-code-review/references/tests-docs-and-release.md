# Tests, Documentation Sync & Release Hygiene

Audit every PR against the repository's **Code + Tests + Docs** Definition of Done, test engineering rigor, and release conventions.

---

## 1. Automated Test Coverage & Test Quality (`tests/`)

### A. Coverage Expectations
- **New features / enhancements**: Must include automated tests at the appropriate layer(s):
  - Pure domain logic (`src/app/data/*`) -> `tests/unit/`
  - SQLite repository, migrations, API routes, Zod validation (`src/db/`, `src/server/`) -> `tests/integration/`
  - React UI interactions, dialogs, accessibility, state integration -> `tests/components/`
  - Cross-page user journeys, responsive layout, persistence across reload -> `tests/e2e/`
- **Bug fixes**: Must include a **regression test** that reproduces the original bug and would fail without the fix.
- **Schema migrations**: If `src/db/schema.ts` or `src/db/client.ts` changes, verify there is an integration test upgrading an **existing pre-migration SQLite database** with populated rows—not just booting a fresh empty DB.
- **Intentional behavior changes**: Existing assertions affected by the change must be updated cleanly (never disabled, skipped with `.skip`/`test.fixme`, or loosened just to pass).

### B. Test Quality & Anti-Patterns
- **Testing behavior, not mocks**: Flag unit/integration tests that mock away the very logic they claim to verify, or assert private implementation details instead of observable outputs/state.
- **Boundary & negative paths**: Confirm tests exercise failure/edge cases—`400`/`409`/`413` responses, rollback on failure, empty states, zero/negative/leap-year/month-end boundaries, and multi-currency edge cases—not only the happy path.
- **Determinism across time & timezones**: Flag tests that depend on `new Date()` ("today"), local timezone offsets, or wall-clock timing without injecting fixed dates or fake timers (tests should not randomly fail at month-end, DST boundaries, or in UTC CI runners).
- **E2E reliability & flakiness**:
  - Flag arbitrary sleeps (`page.waitForTimeout(...)`) instead of web-first assertions (`expect(locator).toBeVisible()`).
  - Flag brittle CSS/XPath selectors instead of accessible roles/labels/test IDs.
  - Ensure tests do not share mutable state across specs or depend on test execution order.
  - For layout/UI changes, check multi-viewport E2E coverage (`desktop`, `tablet`, `mobile`).

---

## 2. Living Documentation Synchronization (`docs/`, `README.md` & `AGENTS.md`)

Check whether the code changes alter behavior, contracts, schema, or test inventory. If yes, verify the corresponding docs were updated in the **same PR** (following `.agents/skills/app-doc-generation/SKILL.md` rules):

- **`docs/spec.md`**: Business rules (`BR-###`), validation constraints, calculation invariants, thresholds, or limits changed.
- **`docs/flows.md`**: User journeys (`Flow A`–`Flow W`) or `Exceptional & Edge Flows` changed.
  - **Tone check**: Must strictly read as plain, non-technical user actions and observable outcomes (`1. User clicks... 2. A dialog opens...`). Flag any code identifiers (component names, function names, variable names, SQL/API mechanics) leaked outside the `**Implementation:**` metadata line.
- **`docs/interfaces.md`**: Environment variables, database files, HTTP endpoints/query params, Electron IPC channels, or `localStorage`/`sessionStorage` keys added or modified.
- **`docs/data-model.md`**: `src/db/schema.ts` or `src/db/client.ts` (`SCHEMA_DDL`, indexes, FKs, triggers) changed.
- **`docs/testing.md`**: Test files added, renamed, removed, or test harness/CI configuration changed.
- **`README.md` & `AGENTS.md`**: Files, directories, or modules added, renamed, or removed from `Project Architecture` in `README.md`; top-level directories/layers or architectural invariants changed in `AGENTS.md`.

---

## 3. PR Scope, Code Hygiene & Release Conventions

- **Scope discipline**: Flag unrelated drive-by refactors, leftover debug `console.log` statements, commented-out code blocks, dead exports/imports, unused dependencies, or accidental edits to `data/*.db` / `logs/` artifacts.
- **Backward compatibility**: Flag silent breaking changes to persisted SQLite data, HTTP API request/response shapes, Electron IPC channels, or `localStorage` keys without migration or fallback handling.
- **Commitlint & Conventional Commits**:
  - Header: `<type>(<optional scope>): <short description>`, <= 72 chars, lowercase, imperative mood.
  - Body: blank line after header, lines wrapped <= 80 chars, no hard tabs (`\t`), no trailing whitespace.
  - Verify with `npx commitlint --from <base> --to HEAD --verbose` when reviewing a branch.
- **Release Notes (`CHANGELOG.md`)**:
  - For user-facing features, behavior changes, or bug fixes, verify a concise entry was added under the active `## [<version>]` section matching `package.json` (`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, or `Security`). Flag missing entries as `Minor` (blocks approval).
- **Semantic Versioning (`package.json`)**:
  - `develop` must remain one SemVer 2.0.0 version ahead of `main` (`PATCH` for fixes, `MINOR` for backward-compatible features, `MAJOR` for breaking changes, `-rc.N`/`-beta.N` for pre-releases).
  - Remember: merging into `main` triggers `.github/workflows/cd.yml`, which automatically tags `v<version>` from `package.json` and publishes a GitHub Release. Flag if a PR targeting `develop` or `main` introduces user-facing/breaking changes without an appropriate version state, or accidentally downgrades/duplicates an existing tag.
- **CI Alignment (`.github/workflows/ci.yml`)**: Confirm changes satisfy all 4 CI gates: `commit-lint`, `code-lint` (`npm run lint`), `build` (`npm run build`), and `test` (`npm test`).
