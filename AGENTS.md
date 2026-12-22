# Finance Tracker

React 18 + Vite 6 + Tailwind CSS v4 + TypeScript personal finance and cash flow dashboard (web + Electron).

---

## Development Server & Commands

- **Dev Server**: `npm run dev` — Vite server on `$PORT` (default `8443`) with HMR
- **Type Checking / Linting / Formatting**: `npm run lint:tsc` (`tsc --pretty --noEmit`), `npm run lint:ts` (ESLint 9, zero warnings), `npm run lint` (`lint:tsc && lint:ts`), `npm run lint:fix`, `npm run format`
- **Build & Preview**: `npm run build` (`vite build`), `npm run preview`
- **Electron**: `npm run build:electron` (`vite build --config vite.electron.config.ts`), `npm run electron:dev`, `npm run electron:dist`
- **Tests**: `npm test` (`vitest run && playwright test`), `npm run test:unit`, `npm run test:integration`, `npm run test:components`, `npm run test:e2e` (15 user journeys across `desktop`, `tablet`, `mobile`)
- **CI/CD**: `.github/workflows/ci.yml` (lint, commitlint, build, full tests on PRs to `main`/`develop`); `.github/workflows/cd.yml` (tags `v<version>` from `package.json`, builds Electron artifacts, publishes GitHub Release on push to `main`).

---

## Architecture & Code Structure

See [`README.md`](README.md#project-architecture) for the full file-by-file tree:

```
electron/                         # Desktop shell (window lifecycle, IPC preload, embedded loopback server)
src/
├── main.tsx                      # Web/renderer entry point
├── styles/                       # Design tokens (:root & .dark), neon palette, Tailwind v4 theme & base CSS
├── db/                           # Drizzle SQLite schema, connection/migrations, and database seeding
├── server/                       # Vite/Electron API routes, Zod RPC schemas, SQLite repository & server logger
└── app/
    ├── App.tsx                   # Root layout and top-level route definitions
    ├── layout/                   # App shell (TopNavigation, Sidebar, MobileNavDrawer, GlobalSearch, NotificationCenter, Electron window/theme sync)
    ├── features/                 # Domain feature pages & dialogs (dashboard, accounts, transactions, goals, settings)
    ├── components/
    │   ├── primitives/           # Radix UI / shadcn/ui primitive wrappers
    │   └── shared/               # Cross-feature reusable widgets, filters, and transaction dialogs
    ├── lib/                      # Client logger, responsive breakpoint hooks, and class utilities
    ├── data/                     # Pure domain engines (analytics, statements, currency, dates, goals, installments, ledger, recurring, search, updates)
    │   ├── defaults/             # Clean production defaults (decoupled from dev fixtures)
    │   ├── fixtures/             # Demo/dev mock datasets
    │   └── repository/           # FinanceRepository interface + HTTP & in-memory implementations
    ├── i18n/                     # Bilingual localization context, formatters, and symmetric en/pt dictionaries
    └── state/                    # React contexts & hooks (Finance, Settings, Notifications, AppUpdates, alerts, search, transaction actions)
```

---

## Agent Harness: Skills, Rules & Hooks

| Component | Trigger / When to Use | Path |
|---|---|---|
| **`feature-implementation`** (Skill) | Default lifecycle for all code/behavior changes (plan -> implement -> verify -> scope-gated subagent review; commit/push/PR only when requested) | [SKILL.md](.agents/skills/feature-implementation/SKILL.md) |
| **`pr-code-review`** (Skill) | Pre-merge / branch diff audit (correctness, security, DB, UI/a11y, tests, docs) | [SKILL.md](.agents/skills/pr-code-review/SKILL.md) |
| **`commit-message-generator`** (Skill) | Conventional Commit messages passing Husky `commitlint` | [SKILL.md](.agents/skills/commit-message-generator/SKILL.md) |
| **`pull-request-generator`** (Skill) | Standardized PR title & description from git log | [SKILL.md](.agents/skills/pull-request-generator/SKILL.md) |
| **`app-doc-generation`** (Skill) | Generating or syncing `docs/` artifacts (`flows`, `spec`, `interfaces`, `data-model`, `testing`) | [SKILL.md](.agents/skills/app-doc-generation/SKILL.md) |
| **UI Design System** (Rule) | Auto-loaded (`glob`) when editing `features/`, `components/`, `layout/`, `styles/`, `i18n/`, `state/` | [ui-design-system.md](.agents/rules/ui-design-system.md) |
| **Backend & Domain** (Rule) | Auto-loaded (`glob`) when editing `data/`, `lib/`, `db/`, `server/`, `electron/` | [backend-and-domain.md](.agents/rules/backend-and-domain.md) |
| **Git Workflow** (Rule) | Auto-loaded (`model_decision`) for git commits, rebases, pushes, PRs | [git-workflow.md](.agents/rules/git-workflow.md) |
| **Release & SemVer** (Rule) | Auto-loaded (`model_decision`) for `package.json` bumps and `develop -> main` releases | [release-versioning.md](.agents/rules/release-versioning.md) |
| **Git Safety Guard** (Hook) | `PreToolUse` (`run_command`) blocking `--no-verify`, bare `--force`, commits/pushes on `main`/`develop`, prod DB destruction, and `force_ask` on `reset --hard`/`clean -f`/`add -A` | [hooks.json](.agents/hooks.json) |
| **Code Invariant Guard** (Hook) | `PreToolUse` (`write_file\|edit_file`) blocking hardcoded Tailwind colors, `--color-*-dot`/`raw`, direct `sonner` imports, and direct `transactions_fts` writes | [hooks.json](.agents/hooks.json) |
| **Cross-File Parity Check** (Hook) | `PostToolUse` + `Stop` continuing if agent-edited `src/db/schema.ts` lacks a `src/db/client.ts` DDL update | [hooks.json](.agents/hooks.json) |
| **Session Context** (Hook) | `SessionStart` injecting a 1-line git branch & dirty-tree snapshot | [hooks.json](.agents/hooks.json) |

---

## Core Non-Negotiable Invariants

Detailed rules live in `.agents/rules/*.md` and auto-load by context; keep these universal invariants in mind during planning and execution:

1. **Strict TypeScript**: Never use `any`; use `PageId` (`src/app/layout/navigation.ts`) for view switching.
2. **Integer Cents & Calendar Dates**: Keep all monetary calculations pure in `src/app/data/` using integer cents (`buildInstallments` allocates remainder cents to first installment) and safe local-date helpers (`parseLocalDate` / `toLocalDateString`, clamping shorter months).
3. **Zero Hardcoded Tailwind Colors**: Never use palette scales (`emerald-500`, `slate-700`, etc.); use semantic tokens (`theme-*`, `bg-card`, `text-foreground`, `border-border/40`) and `--accent-*-*` CSS variables.
4. **Primitives & Component Boundaries**: Compose UI from `src/app/components/primitives/` (never raw interactive HTML tags). `components/*` must never import from `features/*`. Protect system entities (`transfer`, `cash`, `credit-card`).
5. **Responsive & Tabular UI**: Support `360px` to `4K` with zero horizontal overflow; use `@container` inside cards, `min-w-0` around Recharts `ResponsiveContainer`, `tabular-nums` on amounts, and `max-h-[calc(100dvh-2rem)] overflow-y-auto` on dialogs.
6. **Unified Notifications & Resilience**: Use `useNotify()` / `useNotifications()` only (never direct `sonner`), mandatory `notify.undoable` on deletions, `reportSyncError` on persistence failures, `useFinancialAlerts()` as alert single source of truth, `ErrorBoundary`/`ErrorFallback`, and `try/catch` around web storage.
7. **Symmetric i18n**: Zero hardcoded UI strings; add keys symmetrically to `src/app/i18n/locales/en.ts` and `pt.ts`.
8. **DB Isolation & Search Invariants**: Keep `data/finance-tracker.dev.db` and `data/finance-tracker.prod.db` isolated (clean `EMPTY_GOALS_CONFIG` defaults in prod); maintain `transactions_fts` strictly via SQLite triggers; keep `SqliteRepository`, `inMemoryRepository`, and `httpRepository` symmetric with Zod edge validation (`400 Bad Request`).
9. **Zero Silent Failures & Node-Safe Imports**: Never write empty catch blocks; log with context (`logger.ts` / `server/logger.ts`); use relative imports (`../lib/logger`) in `src/app/data/` modules used by server/Node.
10. **Git & Release Hygiene**: Linear history on feature branches targeting `develop`, Husky hooks never bypassed, and `package.json` kept SemVer-ahead of `main` on `develop`.

---

## Feature & Bug-Fix Definition of Done (Code + Tests + Docs Protocol)

Every code change—whether a new feature, enhancement, refactor, or bug fix—must follow [`.agents/skills/feature-implementation/SKILL.md`](.agents/skills/feature-implementation/SKILL.md) as the default procedure and treat **implementation, automated tests, documentation, and scope-gated subagent code review** as a single atomic unit of work (deferring git commit, push, and PR creation until explicitly requested). A task is **not complete** until all four are synchronized:

1. **Implementation & Verification**:
   - Implement the feature or fix adhering to domain, design system, and architectural rules.
   - Run `npm run lint` and `npm run build` (plus `npm run build:electron` if `electron/` or shared server/DB startup changed) to verify zero TypeScript, ESLint, or bundle regressions.
2. **Mandatory Test Coverage (`tests/`)**:
   - **New Features / Enhancements**: Write new unit, integration, component, or E2E tests covering the added behavior and its edge cases.
   - **Bug Fixes**: Always add a regression test that reproduces the bug and proves the fix, and update any existing tests affected by intentional behavioral changes.
   - Run the relevant test suites (`npm run test:unit`, `npm run test:integration`, `npm run test:components`, `npm run test:e2e`) to confirm 100% passing status.
3. **Mandatory Living Documentation Synchronization (`docs/`, `README.md` & `AGENTS.md`)**:
   - **Never allow documentation to drift behind code.** Whenever a change affects system behavior, inspect and update the corresponding documentation artifacts in the same task (consulting [app-doc-generation](.agents/skills/app-doc-generation/SKILL.md)):
     - **[`docs/spec.md`](docs/spec.md)**: Add, update, or remove business rules (`BR-###`) whenever validation rules, calculations, thresholds, limits, or domain invariants change.
     - **[`docs/flows.md`](docs/flows.md)**: Update step-by-step user flows (`Flow A`–`Flow W`) or `Exceptional & Edge Flows` whenever UI journeys, dialog behaviors, or state transitions change. Enforce a strict **plain sequence-of-actions tone** (leave code symbols strictly in `**Implementation:**`).
     - **[`docs/interfaces.md`](docs/interfaces.md)**: Update the external interfaces table whenever environment variables, database files, HTTP endpoints/query params, Electron IPC channels, or `localStorage` keys are added or modified.
     - **[`docs/data-model.md`](docs/data-model.md)**: Update the ER diagram, table definitions, or index specifications whenever `src/db/schema.ts` or `src/db/client.ts` (`SCHEMA_DDL`) changes.
     - **[`docs/testing.md`](docs/testing.md)**: Update the test suite inventory and traceability tables whenever test files are added, renamed, or removed, or when test harness configurations change.
     - **[`CHANGELOG.md`](CHANGELOG.md)**: For user-facing features, behavior changes, or bug fixes, add a concise entry under the active `## [<version>]` section matching `package.json` (grouped by `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, or `Security`), per [release-versioning.md](.agents/rules/release-versioning.md).
     - **[`README.md`](README.md) & [`AGENTS.md`](AGENTS.md)**: Update `Project Architecture` in `README.md` whenever represented files/directories change; update `Architecture & Code Structure` in `AGENTS.md` when top-level directories or architectural layers change.
4. **Scope-Gated Subagent Code Review Loop**:
   - After verification passes, run an independent `self` subagent (`Model: "pro"`, role `PR Code Reviewer`) using [`.agents/skills/pr-code-review/SKILL.md`](.agents/skills/pr-code-review/SKILL.md) (max 3 rounds) immediately for Phase 1 planned work, changes touching high-risk layers (`src/db/`, `src/server/`, `src/app/data/`, `src/app/state/`, `electron/`), changes exceeding `> 3` code files or `> 120` changed lines (excluding `tests/`, `docs/`, and `src/app/i18n/locales/`), or explicit review requests. Small local tweaks defer review to a single consolidated pass before pushing a PR.
   - Fix all valid `Blocker`, `Major`, and `Minor` findings and re-verify before handoff.

---

## Continuous Learning & Self-Improvement Protocol

`AGENTS.md` and `.agents/rules/*.md` are living specifications. Agents must continuously evolve them to capture hard-won knowledge, user feedback, and architectural invariants.

### 1. Triggers for Updating Rules
Propose or apply updates whenever:
- **User Corrections**: The user corrects a pattern, rejects an implementation choice, clarifies a domain constraint, or establishes a new requirement.
- **Recurrent Gotchas & Bug Fixes**: A non-obvious bug or edge case is resolved (e.g., Radix `ScrollArea` requiring `overflow-hidden`, state synchronization pitfalls, CSS collision rules in Tailwind v4).
- **Structural / Architectural Changes**: New modules, directories, domain services, or state contexts are introduced or refactored.
- **Design System Evolution**: New semantic tokens, component guidelines, or anti-spam notification rules are established.

### 2. Maintenance Rules
- **Keep it Actionable & Concise**: Document strict invariants, operational checklists, and prescriptive dos/don'ts. Put domain-specific details in `.agents/rules/*.md` and keep `AGENTS.md` well under Antigravity's 24 KB rule limit.
- **Keep File Trees Accurate**: Sync `README.md` (`Project Architecture`) and `AGENTS.md` (`Architecture & Code Structure`) when structure changes.
- **Preserve Ground Truth**: Never weaken architectural constraints (such as strict typing or zero hardcoded colors) without explicit user instruction.
- **Synchronize with Specialized Skills**: When modifying workflows or verification steps, ensure complementary skills (`feature-implementation`, `pr-code-review`, `commit-message-generator`, `pull-request-generator`, `app-doc-generation`) and [`.agents/README.md`](.agents/README.md) remain aligned.
- **No Uncleaned Hotfixes or Mismatched Extensions**: Never leave temporary in-place fixes, dead artifacts, or mismatched file extensions (e.g., Python code in `.sh` files) behind. Match script extensions to their runtime (e.g., `.py` invoked via `python3`), and if a broken hook/script forces an emergency overwrite, clean up the filename, callers, and references in the same turn.
