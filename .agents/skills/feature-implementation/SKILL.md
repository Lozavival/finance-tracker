---
name: feature-implementation
user-invocable: true
description: >-
  Default mandatory workflow for ALL code and behavior changes in this repo
  (even when not explicitly invoked via /feature-implementation): human-assisted
  planning and spec refinement, autonomous implementation with tests and living
  docs, verification, and a mandatory subagent code review loop (max 3 rounds).
  Git commits, pushing, and PR creation/updates run only when explicitly
  requested. Also supports fast-track post-PR feedback and shipping
  already-implemented local changes.
---

# Feature Implementation

Unified lifecycle runbook for Finance Tracker. Adapts its entry point based on where the task starts, while enforcing `AGENTS.md` (Definition of Done: code + tests + living docs) and `.agents/rules/git-workflow.md`.

---

## Entry-Point Router

| Request Type | Entry Path | Planning Gate | Review Scope |
|---|---|---|---|
| **1. New feature / behavior change** (local by default) | **Phase 1 → Phase 2.2–2.4** (stop after review unless user asked to commit/push/PR) | **Yes** — draft plan, refine spec, wait for approval | Working-tree diff (local) or full `<merge-base>..HEAD` (when shipping) |
| **2. Post-PR follow-up / manual testing feedback** (on an active feature/PR branch) | **Skip Phase 1 → Phase 2** (Fast-Track; commit/push/PR if requested) | No, unless feedback implies a breaking DB schema change, major architectural pivot, or genuine ambiguity | Incremental `<pre-fix-sha>..HEAD` (or full if >5 files, >200 lines, or DB/RPC/repo contract change) |
| **3. Already-implemented local changes** (ready to ship) | **Jump to Phase 2.5** (`./references/pr-workflow.md`) | No | Full (initial PR) or Incremental (follow-up) |

---

## Phase 1 — Plan & Spec Refinement (Human-in-the-Loop)

Use this phase for new features, behavioral changes, refactors, or any work starting from `develop`/`main`:

1. **Explore the codebase**:
   - Inspect affected layers (`src/db/`, `src/server/`, `src/app/data/`, `src/app/features/`, `tests/`, `docs/`).
   - For broad multi-area discovery, delegate read-only exploration to a `research` subagent (`Model: "flash"`).
2. **Clarify ambiguities**:
   - Use `ask_question` when requirements, UX edge cases, or data-migration behaviors have genuine design choices. Do not guess on product decisions.
3. **Draft the Implementation Plan**:
   - Write an Implementation Plan artifact (`RequestFeedback: true`, `UserFacing: true`) covering:
     - **Code changes** across backend, domain, and UI layers.
     - **Automated tests** (`tests/unit/`, `tests/integration/`, `tests/components/`, `tests/e2e/`).
     - **Living documentation updates** (`docs/spec.md`, `docs/flows.md`, `docs/interfaces.md`, `docs/data-model.md`, `docs/testing.md`, `README.md`, `AGENTS.md`).
4. **Hard Approval Gate**:
   - Stop and wait for explicit user approval before modifying any workspace files. Incorporate user refinements until approved.

---

## Phase 2 — Autonomous Implement, Verify, Review & Ship

### 2.1 Branch Safety
1. Check `git branch --show-current`:
   - Never commit directly to `develop` or `main`.
   - If currently on `develop` or `main`, create and switch to a descriptive branch off `origin/develop`: `feat/<slug>`, `fix/<slug>`, `chore/<slug>`, or `docs/<slug>`.
2. If on an existing pushed PR branch:
   - Capture `expected` via `git rev-parse --verify refs/remotes/origin/<branch>` **before** any `git fetch origin` (used later as the explicit `--force-with-lease` lock).
   - Capture `pre_fix_sha` via `git rev-parse HEAD` before making edits (used to scope incremental post-PR review).

### 2.2 Implement (Code + Tests + Living Docs)
1. **Code**: Implement changes following `AGENTS.md` and the domain rules in `.agents/rules/` (`ui-design-system.md`, `backend-and-domain.md`, `release-versioning.md`).
2. **Tests**: Add or update unit, integration, component, and/or E2E tests (always add a regression test for bug fixes).
3. **Living Documentation**: Whenever behavior, business rules, schemas, external interfaces, or test inventories change, activate `.agents/skills/app-doc-generation/SKILL.md` and update the matching `docs/` files, `README.md`, or `AGENTS.md` in the same change set.

### 2.3 Verification Gate
Run the verification suite appropriate to the touched files before review or committing:
- `npm run lint` (`tsc --pretty --noEmit` + `eslint --max-warnings=0`)
- `npm run build` (Vite production bundle)
- `npm run build:electron` (mandatory if `electron/` or shared `src/db/`/`src/server/` startup code changed)
- Relevant test suites (`npm run test:unit`, `npm run test:integration`, `npm run test:components`, and/or targeted Playwright specs)
- If UI styles/components changed, run the color audit check from `.agents/rules/ui-design-system.md`.

### 2.4 Mandatory Subagent Code Review Loop (Always Runs, Max 3 Rounds)
Always invoke a `self` subagent (`Model: "inherit"`, role `PR Code Reviewer`) following `.agents/skills/pr-code-review/SKILL.md` after verification passes—even for local-only changes where the user did not ask to commit, push, or open a PR:
1. **Determine Review Scope**:
   - **Local unshipped changes**: audit the working-tree diff (staged + unstaged + scoped untracked files) plus surrounding context.
   - **Committed branch / PR shipping**: audit full `<merge-base>..HEAD` or incremental `<pre-fix-sha>..HEAD` per `./references/pr-workflow.md` Step 5.
2. **Iterate Until Approved (Max 3 Rounds)**:
   - Address all valid `Blocker`, `Major`, and `Minor` findings, re-run verification (`npm run lint`, `npm run build`, and relevant tests), and send the updated diff to the **same** `PR Code Reviewer` subagent (`send_message`) until it returns `Approve`.
   - If `Request Changes` persists after 3 rounds, stop and report the remaining findings to the user.

### 2.5 Commit, Push & PR (Only When Explicitly Requested)
Run `./references/pr-workflow.md` **only** when the user explicitly asked to commit, push, or open/update a PR (or explicitly invoked `/feature-implementation` to ship end-to-end). Otherwise, stop after Phase 2.4 with the verified, reviewer-approved local working tree and hand off.

When shipping:
- Stage scoped files/hunks cleanly.
- Commit new topics inline with `commit-message-generator`, or follow-ups to branch commits with `git commit --fixup=<introducing-sha>` (kept unsquashed during review).
- If Phase 2.4 already approved the exact tree being committed, skip redundant re-review in `./references/pr-workflow.md` Step 5; otherwise run the subagent `PR Code Reviewer` loop.
- Upon `Approve`, run `autosquash` (if `fixup!` commits exist) and verify exact `HEAD^{tree}` identity.
- Push safely (`-u` on first push, explicit `--force-with-lease` on existing PR branches).
- Draft the PR title and body via a `flash` subagent (`pull-request-generator`) and open or update the PR targeting `develop` via `gh`.

### 2.6 Handoff
Report back to the user with:
- Verification results and review rounds completed
- Changed files and a concise manual testing checklist for what changed
- When Phase 2.5 ran: PR URL, `develop ← <branch>`, final commit SHAs, and any intentionally excluded working-tree files
