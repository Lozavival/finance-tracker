# PR Workflow (Commit, Review, Autosquash, Push & PR)

End-to-end shipping procedure for a single agent owning its feature branch and PR. Composes `commit-message-generator`, `pr-code-review`, and `pull-request-generator` while enforcing `.agents/rules/git-workflow.md`.

## Command Shape Rules (Auto-Approval Friendly)

- Run each `git` and `gh` command as its own step instead of chaining unrelated commands with `&&`.
- Prefer literal values over shell variable expansions (`$VAR`) and command substitutions (`$(...)`) — capture SHAs/branch names in read-only steps first, then pass literal strings to write commands.
- Never use `--no-verify` or `git commit -n`. Husky's `pre-commit` (`npm run lint`) and `commit-msg` (`commitlint`, which ignores `fixup!` by default) must always run.

---

## Step 1 — Pre-flight, Branch & `gh` Auth Check

1. Inspect the working tree and current branch:
   - `git status -s`
   - `git branch --show-current`
   - `git log origin/develop..HEAD --oneline`
   - `git remote -v`
2. Enforce **Branch topic isolation** from `.agents/rules/git-workflow.md` (never commit to `develop`/`main`; branch off `origin/develop` or stack off `HEAD` for unrelated topics; use the parent branch as PR/diff/autosquash base for stacked branches).
3. Check whether `origin/<branch>` already exists locally **before** any `git fetch origin`:
   - `git rev-parse --verify refs/remotes/origin/<branch>`
   - **Exists (existing PR / previously pushed branch):** record the output SHA as `expected` (lease only; do not re-read `origin/<branch>` after fetch to invent `expected`).
   - **Does not exist (new local branch):** mark as the **first-push path**.
4. Verify GitHub CLI authentication:
   - `gh auth status`
   - If unauthenticated, stop and report the error.

---

## Step 2 — Scope Identification & Verification Confirmation

1. Identify the exact files (and hunks, if a file mixes concerns) belonging to the requested change set. Explicitly exclude unrelated modified or untracked files (never use `git add -A` or `git add .` when unrelated files exist).
2. Confirm Finance Tracker's Definition of Done on the current tree (skip only if already verified with no subsequent edits):
   - `npm run lint`
   - `npm run build`
   - `npm run build:electron` (if `electron/` or shared server/DB startup changed)
   - Relevant unit/component/integration/E2E tests
   - Living documentation sync (`docs/spec.md`, `docs/flows.md`, `docs/testing.md`, `CHANGELOG.md` for user-facing changes, etc.) if behavior changed.

---

## Step 3 — Sync with `origin/develop` & Foreign-Push Check

1. Run `git fetch origin`.
2. **Foreign push check** (when `expected` was captured in Step 1):
   - Run `git rev-parse refs/remotes/origin/<branch>`.
   - If it differs from `expected`, another actor updated the branch — **stop and coordinate**; do not rebase, regroup, or push until humans agree.
3. If `origin/develop` moved ahead of `<branch>`:
   - Run `git rebase origin/develop`.
   - If the rebase stops on conflicts, resolve them inside that paused rebase and run `git rebase --continue`, or run `git rebase --abort` and coordinate in the conversation. Do not start fixup autosquash while a rebase is still in progress.

---

## Step 4 — Stage & Commit (Deferred Autosquash)

1. Stage only the scoped files (`git add <paths>`) for a single concern—even when amending an unpushed commit, split independent improvements or global fixes (and their matching tests) into separate atomic commits. When a single file contains hunks for different topics, write a per-hunk patch in `<scratch>/` and stage it with `git apply --cached <scratch>/<topic>.patch`.
2. Decide between **fixup** vs **new commit** (per `.agents/rules/git-workflow.md`):
   - **Follow-up edit to code this branch introduced:**
     - Run `git commit --fixup=<introducing-sha>` (Husky hooks run; never use `--no-verify`).
     - **Defer** `git rebase -i --autosquash` until after the reviewer returns `Approve` (Step 6) so Round 2/3 and post-PR follow-up reviews can inspect an exact incremental diff.
   - **New topic commit (or independent improvement / fix to code already on `develop`):**
     - Read `.agents/skills/commit-message-generator/SKILL.md` **inline** and compose a compliant Conventional Commit message.
     - Commit using multiple `-m` flags (`git commit -m "<header>" -m "<body>"`).

---

## Step 5 — Subagent Pre-Push Code Review Loop (Max 3 Rounds)

> **Skip condition:** Skip Step 5 **only** if Phase 2.4 actually ran, returned `Approve`, and zero edits were made between approval and committing (the committed tree matches the approved working tree). If Phase 2.4 was deferred (small local tweak) **or** any subsequent edits occurred after Phase 2.4 approval, Step 5 **must** run (full or incremental per Step 5.1) before pushing.

Before pushing, run an independent code review via a `self` subagent (`Model: "pro"`, role `PR Code Reviewer`):

1. **Determine Review Mode**:
   - **Full Review** (initial PR creation, OR a post-PR follow-up that modifies `src/db/`, `src/server/rpcSchemas.ts`, `src/app/data/repository/types.ts`, or spans > 5 files / > 200 changed lines):
     - Compute `<merge-base>` (`git merge-base origin/develop HEAD`).
     - Invoke a fresh `self` subagent (`Model: "pro"`, role `PR Code Reviewer`) instructed to read `.agents/skills/pr-code-review/SKILL.md` and audit the full branch diff (`<merge-base>..HEAD`).
   - **Incremental Review** (scoped post-PR follow-up ≤ 5 files and ≤ 200 changed lines without DB schema, RPC schema, or repository contract changes):
     - Invoke a fresh `self` subagent (`Model: "pro"`, role `PR Code Reviewer`) instructed to read `.agents/skills/pr-code-review/SKILL.md`, audit `git diff <pre-fix-sha>..HEAD` plus the full surrounding context of touched files (`pr-code-review` Step 3), and verify zero regressions against the branch's existing behavior.
   - Both modes must return a clear verdict (`Approve` or `Request Changes`) with `file:line` findings grouped by severity (`Blocker`, `Major`, `Minor`, `Nit`).
2. **Record `prev_reviewed_sha`** (`git rev-parse HEAD`) after Round 1.
3. **If `Approve`** (or only optional nits): proceed to Step 6.
4. **If `Request Changes`**:
   - Address all valid `Blocker`, `Major`, and `Minor` findings.
   - Commit each fix into the commit that introduced the code using `git commit --fixup=<introducing-sha>` (leave unsquashed for the incremental check).
   - Re-run `npm run lint`, `npm run build`, and relevant tests.
   - Message the **same** `PR Code Reviewer` subagent (`send_message` to its `conversationId`) with the incremental delta `<prev_reviewed_sha>..HEAD`, asking it to verify all prior findings are resolved and check touched files for regressions. Update `prev_reviewed_sha` before each subsequent round.
5. **Loop cap — max 3 rounds**: If `Request Changes` persists after 3 review rounds, **stop without pushing** and report the remaining findings to the user.

---

## Step 6 — Post-Approval Autosquash & `HEAD^{tree}` Identity Guard

If any `fixup!` commits exist on the branch since `<merge-base>`:

1. Capture the approved tree hash in its own read-only step:
   - `git rev-parse HEAD^{tree}` → record as `pre_squash_tree`.
2. Compute the explicit autosquash base:
   - `git rev-parse refs/heads/<branch>` → `<branch-sha>`
   - `git merge-base origin/develop <branch-sha>` → `<merge-base-sha>`
3. Fold non-interactively:
   - `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <merge-base-sha>`
4. Capture the post-squash tree hash:
   - `git rev-parse HEAD^{tree}` → compare with `pre_squash_tree`.
5. **Tree-equality check**:
   - **Identical (`post_squash_tree == pre_squash_tree`)**: The final squashed tree is byte-for-byte identical to the reviewer-approved tree. Proceed directly to Step 7 (no re-review needed).
   - **Different (`post_squash_tree != pre_squash_tree`, e.g., conflict resolution altered code)**: Re-run `npm run lint`, `npm run build`, and relevant tests, then send `git diff <pre_squash_tree> HEAD` to the `PR Code Reviewer` for a quick delta confirmation before pushing.

---

## Step 7 — Push Branch

1. Confirm `git branch --show-current` is `<branch>` (never `develop` or `main`).
2. Push to **this PR branch only**:
   - **First-push path** (no remote branch yet):
     `git push -u origin <branch>`
   - **Existing PR branch path** (`expected` captured in Step 1):
     `git push --force-with-lease=<branch>:<expected> --force-if-includes origin HEAD:<branch>`
     On success, update `expected` to `HEAD`. On lease failure, stop and coordinate — a foreign push raced this session.

---

## Step 8 — Open or Update PR (`flash` Subagent + `gh`)

1. Invoke a read-only `research` subagent (`Model: "flash"`, role `PR Description Drafter`) instructed to:
   - Read `.agents/skills/pull-request-generator/SKILL.md`.
   - Inspect `git log --oneline origin/develop..HEAD` and full commit bodies (`git log -n <count> HEAD`).
   - Return:
     1. The **Recommended** Conventional Commit PR title.
     2. The raw markdown PR description (without outer copy-paste code fences, no "Commits Included" section, no commit tags in headings), incorporating the parent's verification results and intent brief.
2. Write the returned markdown description to `<scratch>/pr-body.md`.
3. Check for an existing open PR on `<branch>`:
   `gh pr list --head <branch> --state open --json number,url`
   - **No open PR exists:** open a **ready-for-review** PR targeting `develop` (use `--draft` only if the user explicitly requested a draft):
     `gh pr create --base develop --title "<title>" --body-file <scratch>/pr-body.md`
   - **Open PR already exists:** update it if title or scope changed:
     `gh pr edit <number> --title "<title>" --body-file <scratch>/pr-body.md`
4. Return the PR URL, `develop ← <branch>`, final commit SHAs, review rounds completed, verification results, and any intentionally excluded working-tree files.

---

## Hard Rules

- Never merge, approve without authorization, rebase or force-push to `main`, `develop`, or another person's PR branch, rewrite history outside this branch, skip hooks (`--no-verify` / `git commit -n`), or request re-review on GitHub.
- Release PRs (`develop` → `main`) are out of scope for rebasing or force-pushing.
