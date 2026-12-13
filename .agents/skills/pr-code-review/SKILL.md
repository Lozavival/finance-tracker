---
name: pr-code-review
description: Thorough PR-level code review covering correctness, logic flaws, corner cases, state/concurrency, security, performance, backend/data integrity, frontend/UX/a11y, tests, documentation sync, and release hygiene.
argument-hint: 'Optional: base branch, commit range, or PR target (defaults to diff against develop or main, or staged/unstaged changes).'
user-invocable: true
---

# Pull Request Code Review

Use this skill to perform a thorough, staff-engineer-level review of a branch, commit range, pull request, or working-tree diff before merging.

## Purpose & Philosophy

- **Treat `AGENTS.md` as the floor, not the ceiling**: Project rules in `AGENTS.md` catch known repo conventions, but a real PR review must actively hunt for **logic flaws, subtle corner cases, state-machine/temporal bugs, security vulnerabilities, data-migration hazards, React/TypeScript anti-patterns, resource leaks, and maintainability traps** that are *not* codified in `AGENTS.md` or enforced by linters.
- **Review for real risk, not cosmetic bikeshedding**: Prettier (`npm run format`), ESLint (`npm run lint:ts`), and TypeScript (`npm run lint:tsc`) handle formatting and surface syntax. Spend review depth on what automated tooling cannot catch.
- **Think adversarially**: For every changed code path, ask: *What happens on empty/zero/max inputs? What if two actions happen out of order or concurrently? What if an existing user upgrades from an older database or `localStorage`? What if an external API or localhost caller sends hostile/malformed data? What happens if the app stays open across midnight or closes mid-request?*
- **Verify before reporting**: Never report speculative bugs, unverified file paths, or assumed behavior. Read the full surrounding context of every modified file, trace callers and callees, and confirm invariants directly in the codebase before raising a finding.
- **Keep findings actionable**: Every finding must cite an exact `file:line` location, explain the concrete failure scenario or invariant violation, and give a specific, minimal fix recommendation.

---

## Step-by-Step Review Procedure

### 1. Resolve the Diff Scope

Determine what is being reviewed based on the user's request (or auto-detect):

- If a base branch or commit range is specified (e.g., `develop...HEAD`, `main...HEAD`, `<sha1>..<sha2>`):
  ```bash
  git status -sb
  git log --oneline <base>..HEAD
  git diff --stat <base>...HEAD
  ```
- If no target is specified:
  - Check `git status -sb` for uncommitted/staged work, or compare the current branch against `develop` (or `main` if `develop` is absent/identical):
    ```bash
    git status -sb
    git diff --stat
    git diff --stat --cached
    git diff --stat develop...HEAD
    ```
- Inspect the actual patch with `git diff` (for the resolved range or working tree).

### 2. Triage Changed Files & Load Reference Guides

Always read the applicable reference guides in `./references/` before auditing the code:

1. **Always load**:
   - [Correctness, State, Security & Performance](./references/correctness-and-state.md)
   - [Tests, Documentation Sync & Release Hygiene](./references/tests-docs-and-release.md)
2. **Load if `src/server/`, `src/db/`, `src/app/data/`, or `electron/` changed**:
   - [Backend, Database, Domain & Electron Integrity](./references/backend-and-data.md)
3. **Load if `src/app/` (UI, styles, layout, state, i18n) changed**:
   - [Frontend, UX, Accessibility & Design System](./references/frontend-and-ux.md)

### 3. Read Surrounding Context & Cross-File Contracts

Diff hunks alone hide bugs. For every non-trivial change:

- Read the full modified function/component and its imports/types (`read_file`), not just the changed lines.
- Trace callers, consumers, and side effects across the codebase (`rg -n`).
- Verify symmetric cross-file contracts:
  - `src/db/schema.ts` <-> `src/db/client.ts` (`SCHEMA_DDL` and existing-DB `ALTER TABLE` / backfill migrations)
  - `src/app/data/repository/types.ts` <-> `SqliteRepository` <-> `inMemoryRepository` <-> `httpRepository` <-> `serialization.ts`
  - `src/server/rpcSchemas.ts` <-> `src/server/apiPlugin.ts` <-> client callers
  - `src/app/i18n/locales/en.ts` <-> `src/app/i18n/locales/pt.ts`
  - Code behavior <-> `docs/spec.md`, `docs/flows.md`, `docs/interfaces.md`, `docs/data-model.md`, `docs/testing.md`, `README.md`, and `AGENTS.md`

### 4. Run Automated Diff Audits & Verification Commands

Run targeted diff greps against the resolved diff (`git diff <range>` or `git diff`):

```bash
# 1. Prohibited hardcoded Tailwind palette colors
git diff <range> | grep -E '^\+' | grep -E '\b(emerald|cyan|amber|rose|violet|indigo|sky|blue|red|green|yellow|slate|zinc|gray)-[0-9]{2,3}\b' || true

# 2. Floating-point money formatting/rounding outside display formatters
git diff <range> | grep -E '^\+' | grep -E '\.(toFixed|toPrecision)\(' || true

# 3. Silent catch blocks
git diff <range> | grep -E '^\+' | grep -E 'catch\s*(\([a-zA-Z0-9_]*\))?\s*\{\s*\}|\.catch\(\(\)\s*=>\s*\{\s*\}\)' || true

# 4. Unscoped SQLite queries missing workspaceId
git diff <range> -- src/server/sqliteRepository.ts | grep -E '^\+' | grep -E '\.(where|delete|update)\(' | grep -v 'workspaceId' || true

# 5. Type/lint escapes, direct toast imports, unsafe HTML/shell, or debug leaks
git diff <range> | grep -E '^\+' | grep -E "from ['\"]sonner['\"]|@ts-ignore|@ts-nocheck|eslint-disable|:\s*any\b|\bas any\b|as unknown as|dangerouslySetInnerHTML|shell:\s*true|console\.(log|debug)\(|waitForTimeout\(" || true
```

Run verification commands appropriate to the scope (always report exact commands run and results):

- `npm run lint` (`tsc --pretty --noEmit` + `eslint --max-warnings=0`)
- `npm run build` (Vite production bundle)
- `npm run build:electron` (mandatory if `electron/` or shared `src/db/`/`src/server/` startup code changed)
- Relevant test suites: `npm run test:unit`, `npm run test:integration`, `npm run test:components`, and/or `npm run test:e2e` (or targeted `vitest`/`playwright` specs).
- If reviewing a branch/PR for merge readiness, check commit format with `npx commitlint --from <base> --to HEAD --verbose` if commits exist.

### 5. Synthesize the PR Review Report

Assign each confirmed issue a severity and output the structured report below.

---

## Severity Taxonomy

- **Blocker**: Must be fixed before merge. Includes data loss or corruption, financial math/cents errors, breaking existing SQLite database upgrades, cross-workspace data leakage, security vulnerabilities, silent error swallowing on critical paths, failing lint/build/tests, or broken core user flows.
- **Major**: Significant bug, edge-case or race-condition failure, missing database transaction, missing repository/schema/i18n parity, accessibility regression, UX deadlock (e.g., missing undo on delete, missing loading/error state), noticeable performance regression, or missing required tests/documentation sync.
- **Minor**: Maintainability or clarity improvement, missing non-critical edge-case guard, minor over-engineering/duplication, or incomplete test edge case.
- **Nit**: Optional polish or naming suggestion with negligible risk (keep these sparse and clearly labeled).

### Verdict Rules
- **`Request Changes`**: Required whenever there is at least one **Blocker**, **Major**, or **Minor** finding.
- **`Approve`**: Allowed **only** when there are zero Blocker, zero Major, and zero Minor findings (clean or optional **Nit**s only).
- **`Comment`**: Informational or exploratory reviews where no approval verdict was requested.

---

## Standardized Review Output Format

Present your review using this structure:

```markdown
## PR Review Summary

- **Verdict**: `Approve` | `Request Changes` | `Comment`
- **Scope**: `<branch/range or working tree, files changed summary>`
- **Verification**:
  - `npm run lint`: <pass/fail/not run>
  - `npm run build`: <pass/fail/not run>
  - Tests: <exact suites run and results, or not run>
  - Diff audits: <clean or matched items>

---

### Blockers
- **[Blocker] <Short title>** — `path/to/file.ts:123`
  - **Issue**: <Concrete explanation of the bug, failure mode, or invariant violation>
  - **Fix**: <Specific recommended change>

### Major Findings
- **[Major] <Short title>** — `path/to/file.ts:45`
  - **Issue**: ...
  - **Fix**: ...

### Minor & Nits
- **[Minor] <Short title>** — `path/to/file.ts:88`
  - ...

---

### Tests, Docs & Release Checklist
- **Tests**: <Covered / missing regression or feature tests>
- **Docs (`docs/`, `README.md` & `AGENTS.md`)**: <In sync / needs update in specific files>
- **Release & Commits**: <Commitlint / SemVer `package.json` status if relevant>

### Positive Notes
- <Brief note on well-handled edge cases, clean architecture, or thorough tests>
```

If a severity section has no findings, omit it or state `None`. Do not invent findings to fill sections.

---

## Reference Guides

- [Correctness, State, Security & Performance](./references/correctness-and-state.md)
- [Backend, Database, Domain & Electron Integrity](./references/backend-and-data.md)
- [Frontend, UX, Accessibility & Design System](./references/frontend-and-ux.md)
- [Tests, Documentation Sync & Release Hygiene](./references/tests-docs-and-release.md)
