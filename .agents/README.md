# Finance Tracker — Agent Harness Guide

Human-facing architecture overview and operator cheat sheet for the `.agents/` workspace harness.

> [!NOTE]
> This file is strictly for human reference and is **never** auto-loaded into agent context. Source-of-truth rules and procedures live in [`AGENTS.md`](../AGENTS.md), [`rules/`](rules/), [`skills/`](skills/), and [`hooks.json`](hooks.json).

---

## 1. Four-Layer Architecture

| Layer | Location | Loading Behavior | Responsibility |
|---|---|---|---|
| **Core Floor** | [`../AGENTS.md`](../AGENTS.md) | `always_on` (< 24 KB) | Commands, repo tree, 10 core invariants, Definition of Done (code + tests + docs) |
| **Domain Rules** | [`rules/`](rules/) | `glob` / `model_decision` | Context-scoped standards: [UI Design System](rules/ui-design-system.md), [Backend & Domain](rules/backend-and-domain.md), [Git Workflow](rules/git-workflow.md), [Release & SemVer](rules/release-versioning.md) |
| **Workflow Skills** | [`skills/`](skills/) | On-demand / `/slash` | Multi-step runbooks with progressive `references/`: [`feature-implementation`](skills/feature-implementation/SKILL.md), [`pr-code-review`](skills/pr-code-review/SKILL.md), [`commit-message-generator`](skills/commit-message-generator/SKILL.md), [`pull-request-generator`](skills/pull-request-generator/SKILL.md), [`app-doc-generation`](skills/app-doc-generation/SKILL.md) |
| **Lifecycle Hooks** | [`hooks.json`](hooks.json) & [`hooks/`](hooks/) | Deterministic (`< 30ms`, 0 tokens) | Mechanical safety guards, parity checks, and session orientation |

---

## 2. End-to-End Feature Lifecycle (`feature-implementation`)

```mermaid
flowchart TD
    Start["User Request"] --> Classify{"Entry Point"}

    Classify -->|"1. New feature / behavior change"| P1["Phase 1: Plan and Refine Spec (Human-in-the-Loop)"]
    P1 --> Clarify["Explore codebase + ask_question for ambiguities"]
    Clarify --> PlanArt["Draft Implementation Plan (Code + Tests + Living Docs)"]
    PlanArt --> Gate{"User approves plan?"}
    Gate -->|"Refinements requested"| Clarify
    Gate -->|"Approved"| P2

    Classify -->|"2. Post-PR feedback (on active PR branch)"| Escalate{"Breaking schema or ambiguous pivot?"}
    Escalate -->|"Yes"| P1
    Escalate -->|"No (Fast-Track)"| P2

    Classify -->|"3. Already-implemented local changes"| PRFlow

    subgraph P2["Phase 2: Autonomous Implement, Verify, Review and Ship"]
        direction TB
        Code["Implement Code + Tests + Living Docs (AGENTS.md Definition of Done)"]
        Verify["Verification Gate (npm run lint, build, targeted tests)"]
        ReviewThreshold{"Meets local review threshold?"}
        Review["Subagent Code Review Loop (pro model, max 3 rounds)"]
        ReviewGate{"Verdict == Approve?"}
        Fix["Fix Blocker/Major/Minor + re-verify"]
        StopCap["Stop and report remaining findings"]
        ShipGate{"Ship / PR requested?"}
        LocalHandoff["Hand back verified local diff"]

        subgraph PRFlow["Phase 2.5: PR Workflow (references/pr-workflow.md)"]
            direction TB
            Branch["Branch safety check (create feat/fix branch off origin/develop; capture expected lease SHA if pushed)"]
            Commit["Stage and Commit (inline commit-message-generator for new commits; git commit --fixup for follow-ups)"]
            PRReview["PR Code Review (if not already approved on exact tree)"]
            Squash["Autosquash fixups (if any) + verify HEAD^{tree} == pre_squash_tree"]
            Push["Safe Push (-u on first push, explicit --force-with-lease on existing PR)"]
            PR["Open / Update PR via gh (title and body drafted by flash subagent)"]

            Branch --> Commit --> PRReview --> Squash --> Push --> PR
        end

        Code --> Verify --> ReviewThreshold
        ReviewThreshold -->|"Yes (Phase 1 / high-risk / >3 files or >120 lines)"| Review --> ReviewGate
        ReviewThreshold -->|"No (small tweak: defer to PR)"| ShipGate
        ReviewGate -->|"Request Changes (rounds < 3)"| Fix --> Review
        ReviewGate -->|"Request Changes (rounds == 3)"| StopCap
        ReviewGate -->|"Approve"| ShipGate
        ShipGate -->|"No (local default)"| LocalHandoff
        ShipGate -->|"Yes"| PRFlow
    end

    PR --> HumanTest["Hand back to User (PR URL + manual test checklist)"]
    HumanTest -->|"User reports issues"| Classify
```

---

## 3. Subagent & Model Delegation Map

| Task | Execution Mode | Model | Why |
|---|---|---|---|
| **Broad codebase discovery** | `research` subagent (optional) | `flash` | Keeps multi-file search output out of main planning context |
| **Commit message drafting** | Inline ([`commit-message-generator`](skills/commit-message-generator/SKILL.md)) | Active | Parent already holds the exact *why* and diff; `--fixup` skips it |
| **PR code review** | `self` subagent (`PR Code Reviewer`) | `pro` | Unbiased, full-reasoning audit on larger model tier; reused via `send_message` in Round 2/3 |
| **PR title & body drafting** | `research` subagent (`PR Description Drafter`) | `flash` | Keeps verbose `git log` outputs and PR markdown out of parent context |

---

## 4. Deterministic Lifecycle Hooks

| Hook Event | Script | Behavior |
|---|---|---|
| `SessionStart` | [`session-context.sh`](hooks/session-context.sh) | Injects a 1-line `systemMessage` with current branch, staged/modified/untracked counts, and `origin/develop` ahead count |
| `PreToolUse` (`run_command`) | [`git-safety.sh`](hooks/git-safety.sh) | **`deny`**: `--no-verify`, `commit -n`, bare `--force`/`-f`/`--force-with-lease`, `+` refspecs, commits/pushes on `main`/`develop`, prod DB destruction/redirection. **`force_ask`**: `git reset --hard`, `git clean -f`, `git add -A` / `.` with untracked files |
| `PreToolUse` (`write_file\|edit_file`) | [`code-invariant-guard.sh`](hooks/code-invariant-guard.sh) | **`deny`**: hardcoded Tailwind palette classes, `--color-*-dot`/`raw` collisions, direct `sonner` imports (outside allowed files), direct `transactions_fts` writes outside `src/db/client.ts` |
| `PostToolUse` (`write_file\|edit_file`) + `Stop` | [`parity-check.sh`](hooks/parity-check.sh) | Tracks agent-edited files per conversation and **`continue`**s (once per turn) if `src/db/schema.ts` was modified without `src/db/client.ts` (ignoring read-only turns, user edits, and `tsc`-enforced pairs) |

---

## 5. Day-to-Day Operator Cheat Sheet

| Goal | How to Invoke |
|---|---|
| **Start a new feature or behavior change** | Describe the change (runs `feature-implementation` Phase 1 plan & approval gate, then Phase 2.2–2.4 implement, verify & local subagent review) |
| **Ship a feature or changes end-to-end** | `/feature-implementation <describe feature>` or ask to commit/push/open PR (runs full Phase 2.5 [`pr-workflow.md`](skills/feature-implementation/references/pr-workflow.md)) |
| **Small local tweak / post-PR feedback** | Describe the fix (fast-tracks Phase 2.2–2.3; defers review to PR time unless high-risk or >3 code files / >120 lines; ships when requested) |
| **Commit & open/update PR for already-implemented edits** | `/feature-implementation` noting changes are ready to ship (jumps to [`pr-workflow.md`](skills/feature-implementation/references/pr-workflow.md)) |
| **Run a standalone pre-merge review** | `/pr-code-review` |
| **Generate a Conventional Commit command** | `/commit-message-generator` |
| **Generate a PR title & description only** | `/pull-request-generator` |
| **Sync application docs with code changes** | `/app-doc-generation` |
