---
trigger: model_decision
description: >-
  Git branching, linear history, fixup+autosquash, explicit force-with-lease
  push safety, clean staging, and PR workflow rules. Activate whenever running
  git commits, rebases, pushes, or pull request operations.
---

# Git Workflow Rules

## Branch topic isolation

- Never commit directly to `develop` or `main`.
- **One topic per branch:** Create a new branch (`feat/<slug>`, `fix/<slug>`, `chore/<slug>`, or `docs/<slug>`) when starting from `develop`/`main` **or** when the task is a distinct feature or fix unrelated to the current branch's commits.
- **Base selection (independent vs. stacked):** Branch off `origin/develop` for independent work, or stack off `HEAD` when building sequentially on top of an existing feature branch. For stacked branches, target the parent branch for PRs, review diffs, and autosquash merge-base until the parent merges into `develop`.
- Reuse the current feature branch **only** for follow-up edits or fixes belonging to that branch's existing work.

## Git history before pull requests

Keep commits atomic. **Linear history is required.** Before you continue work,
rebase when `develop` moves. When the pull request is open, rebase and push with
an **explicit** force-with-lease on the PR branch only (never on `develop` or
someone else's branch). A bare `git push --force-with-lease` after
`git fetch origin` compares against the updated remote-tracking ref and does not
protect against another developer's push.

Before you open a pull request, inspect every commit on the branch since the
merge-base with `develop`. Fold follow-up edits to code **this branch
introduced** into the commit that introduced that code:
`git commit --fixup=<introducing>` for the staged fix, then fold with an
explicit base (bare `-i --autosquash` uses `@{upstream}`, so the target commit
can sit outside the range and the fixup stays separate). Always use
`--fixup=<introducing>` for follow-up fixes to commits introduced on the current
branch—even when the branch is already pushed and the user only asked to commit
(do not default to a standalone commit out of hesitation over pushed history):

- **Autosquash base (one expression):**
  `$(git merge-base origin/develop "$(git rev-parse "refs/heads/$branch")")`
  (a tag can shadow `refs/heads/$branch` if you use only the branch name).
- **Autosquash command:**
  `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <merge-base>`

When `git rebase origin/develop` stops on conflicts, resolve them inside that
paused rebase and run `git rebase --continue`, or run `git rebase --abort` and
coordinate in the conversation. Do not start fixup autosquash while a rebase is
still in progress.

Keep a **separate** commit when the change is an independent improvement or
fixes code that already lives on `develop`. Even on the same feature branch (and
even when amending an unpushed commit), keep independent fixes or cross-cutting
UI/infra improvements in separate atomic commits rather than folding them into
a feature commit. Always pair each test with the commit that introduces or
fixes the behavior it asserts.

**One commit per orthogonal capability:** Do not bundle two orthogonal
capabilities into one commit merely because they were planned, implemented, or
reviewed together in the same session or `implementation_plan.md`. Apply the
orthogonality test before committing: if capability B is neither required by nor
a consequence of capability A (e.g., it can be explained, reviewed, tested, or
reverted independently—such as adding an optional `until` end condition alongside
multi-frequency cadences), ship them as separate atomic commits, each paired with
its own schema/migration, UI, i18n, tests, and docs.

During a PR code review loop or post-PR follow-up, keep `fixup!` commits
unsquashed while the reviewer audits the incremental delta; fold them via
`GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <merge-base>` immediately upon
approval and verify `HEAD^{tree}` matches the approved tree before pushing.

## Branch push safety (open pull request)

Two values stay separate for the pull request head `$branch`:

| Value      | Meaning                                                                                                                                                                     |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expected` | Remote tip this session last saw or pushed for `$branch` (captured from local `origin/$branch` before `git fetch origin`, or updated after a successful push). Lease only. |
| `HEAD`     | Local tip on `$branch`. May move freely after the start check (rebase, fixup+autosquash, edits).                                                                            |

- **Foreign push check** (once per rewrite cycle, before the first local rewrite):
  Capture `expected` from local `origin/$branch` *before* running `git fetch origin`.
  After `git fetch origin`, compare `git rev-parse "origin/$branch"` to `expected`.
  If they differ, another actor updated the branch—stop and coordinate; do not
  rebase, regroup, or push until humans agree.
- **Local rewrites:** `git rebase origin/develop` and fixup+autosquash move `HEAD`
  on `$branch` with no `HEAD` versus `expected` comparison.
- **Push (existing remote branch):** Confirm `git branch --show-current` is `$branch`,
  then push to **this PR branch only** with:
  `git push --force-with-lease="$branch:$expected" --force-if-includes origin "HEAD:$branch"`
  On success, update `expected` to `HEAD`. On lease failure, stop and coordinate—a
  foreign push raced this session.

## Commit hygiene & skills

- **Message composition:** Activate the `commit-message-generator` skill whenever
  composing new commit messages so Husky's `commitlint` hook passes.
- **End-to-end feature & PR shipping:** When implementing a feature end-to-end or
  staging, committing, reviewing, and opening/updating a PR, activate the
  `feature-implementation` skill (and its `references/pr-workflow.md` runbook).
- **Clean staging:** Never stage unrelated untracked or working-tree files alongside
  topic commits; use hunk staging (`git apply --cached`) when one file spans multiple
  commits.
- **Protected branches:** Never commit directly to `main` or `develop`. Always verify
  `git branch --show-current` (or `git status -sb`) before staging or committing, and
  create a descriptive feature branch (`feat/`, `fix/`, `chore/`, `docs/`) first.
- **Post-rewrite working-tree check:** After any commit split, `reset`, or
  `checkout`, run `git status --short` and verify no stale editor buffers or
  unintended diffs remain in the workspace.
- **Release PRs:** Feature/fix PRs target `develop`. Release PRs (`develop` → `main`)
  are never rebased or force-pushed.

## What it never does

- Merge, approve without authorization, commit directly to `main` or `develop`, rebase
  or force-push to `main`, `develop`, or another person’s pull request branch, rewrite
  history outside its own PR branch, skip hooks (`--no-verify`), or request re-review.
