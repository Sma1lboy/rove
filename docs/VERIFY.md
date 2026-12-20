# Verification and outcomes

`rove api verify` audits a session's branch before merging using an independent, cross-engine Agentic Rubric verifier. Every run writes a structured record to `~/.rove/outcomes.jsonl`, which `rove api outcomes` summarizes.

## Quick start

```bash
# Deterministic risk profile only (zero tokens, <100 ms)
rove api verify --task-id <id> --risk-only

# Selective cross-engine verification (skips L0 low-risk diffs)
rove api verify --task-id <id> --if-risky

# Closed-loop verify + auto-repair on BLOCK
rove api verify --task-id <id> --repair

# Read verification history and vendor-pair effectiveness
rove api outcomes --repo "$PWD"

# Probe cross-branch file overlaps, semantic collisions, and in-memory merges
rove api integrate --repo "$PWD" --check "bun run typecheck"

# Distill recurring defects into deterministic checks and path-scoped rules
rove api distill-guards --repo "$PWD"
```

## Speculative integration (`integrate`)

Parallel worktrees often pass local tests while colliding semantically at merge time. `rove api integrate` inspects active local worktrees without modifying any checkout:

- Builds per-branch file, exported-symbol, relative-import, and side-effect manifests relative to each branch's merge-base.
- Flags both direct file overlaps and zero-git-conflict semantic collisions (exported symbol edits imported by sibling branches, or global listeners paired with dynamic imports/Workers in the same package).
- Runs in-memory `git merge-tree --write-tree` probes pairwise and across the full batch.
- With `--check CMD`, materializes the combined speculative tree into a throwaway directory, runs the command, and isolates individual branches if the batch fails.

It needs a target: `--task-ids a,b`, `--group GROUPID`, or `--repo PATH` (otherwise `MISSING_TARGET`). With `--repo` or `--group` it takes at most `--limit N` (default 12) of the most recently updated unfinished sessions, one per worktree. `--base REF` defaults to `origin/main`, then `main`, then `HEAD`, and `--timeout SEC` caps each `--check` run (default 180).

## Guard distillation (`distill-guards`)

`rove api distill-guards` clusters recurring findings in `~/.rove/outcomes.jsonl` into:

- **Deterministic check candidates**: structural signals (`packaging_or_build`, `global_listener`, `dynamic_import_or_worker`, `daemon_or_pty_lifecycle`) that should become `pre-pr` or architecture tests.
- **Spatio-temporal rules**: path-scoped reminders attached to repeatedly failing files.
- **Routing calibrations**: writer→verifier pairs with high `BLOCK` rates or clean `L0` streaks.

A candidate needs at least `--min-count N` occurrences (default 2). `--limit N` sets how many of the most recent records it reads (default 200, `0` for all), and `--repo PATH` keeps only that repo's records. `rove api outcomes` takes the same `--repo` and `--limit` (default 50) plus `--task-id`, `--verdict PASS|WARN|BLOCK|SKIPPED`, `--writer VENDOR` and `--verifier VENDOR` filters.

## How it works

1. **Deterministic risk profiling (`L0` / `L1` / `L2`)**: Inspects the worktree (committed, uncommitted, and new untracked non-ignored files) against the merge base with its base ref for high-impact signals — cross-package spans, large source churn, global event listeners, dynamic imports or Workers, build/packaging manifests, daemon/PTY lifecycle paths, OS-specific IPC, and layout/reconciliation changes.
2. **Heterogeneous engine selection**: Picks a read-only verifier engine different from the session's writer (`claude` → `codex`, `codex` → `claude`) so same-model blind spots do not repeat. Pass `--engine` to choose explicitly or `--allow-same-engine` when only one CLI is installed.
3. **Dual-track Agentic Rubric**: The verifier explores the worktree in read-only mode, builds a 3–6 item repository-grounded rubric covering both local diff-hunk invariants and repo-wide sibling contracts, and returns a structured Evidence Packet (`verdict`, `rubric`, `findings`, `topFindings`, `liveChecksNeeded`, `usage`).
4. **Optional self-repair (`--repair`)**: When the verdict is `BLOCK`, Rove formats the top ranked high/medium findings into a concise repair prompt and sends it back to the session with `--expect-report`.
5. **Outcome ledger (`~/.rove/outcomes.jsonl`)**: Every verification run appends metadata (risk signals, writer→verifier pair, verdict, hot files, latency, token usage) to power ongoing routing and guardrail decisions.

## Multi-repository verification

For a multi-repository session, `verify` returns one entry per checkout in `repos`.
Each uses its own PR or task base. An explicit `--base` overrides only the primary.
Rove checks all worktree paths and base refs before starting reviewers, then runs
each review separately, including risk selection, timeout, outcome and any repair
message. The overall verdict is the most severe result (BLOCK, WARN, PASS, SKIPPED)
when all entries have verdicts. A single checkout keeps its original response shape.

## Linked worktrees

For a managed workspace link, `verify` runs at the checkout on the registered
machine. That machine needs the verifier installed and keeps the outcome under
the remote task ID. The response identifies both IDs and the local writer.
Repair prompts return to the local session. Multi-repository links and a
second forwarding hop are unsupported.

Use `integrate --task-ids a,b` for links to one host. The response uses remote
IDs and includes a local-to-remote map in `remoteTaskIds`. Repository and group
scans remain local. For a shell check, explicitly select the machine with
`--machine` and use its task IDs.

## See also

- [Agent API](API.md)
- [Verification flywheel design](design/verification-flywheel.md)

## Review during land

Use `rove api land --task-id <id> --verify` for a clean local single-repository branch.
After preflight Rove runs `verify --if-risky --repair` against the current destination commit.
A BLOCK stops the merge with `VERIFY_BLOCKED` and includes repair delivery details in
`verification`. Review the fixes and run the command again. PASS, WARN and low-risk
or empty skips can proceed after a second check of both tips. This check does not lock Git.
A verifier failure stops the merge. Plain land and dry runs never start a reviewer.

Integration also recognizes workspace package imports when a package under
`packages/` maps `./*` to `./src/*` in its committed package metadata.
Listener warnings pair added global error, unhandled rejection, message error
or Vite preload error handlers with a dynamic load in the same package.
These line-based signals can miss multiline registrations and computed event names.

## Check what happened after review

New outcomes retain the individual findings in the local ledger. A clean worktree
also records its commit. In a Rove checkout run `bun packages/rove/scripts/review-feedback.ts sync`
to correlate the latest 20 GitHub PRs to those commits. The command appends
changed unit-gate results and merge state to `outcomes.jsonl.feedback`.
A superseded revision never inherits its replacement's passing checks.

Record a confirmed fix, false positive or later regression with a test or commit as evidence.
The number is the one-based index in the outcome's findings. Regressions apply to the review.
Inspect the history with `rove api outcomes`. CI success alone never confirms a fix.

```sh
bun packages/rove/scripts/review-feedback.ts mark OUTCOME_ID fixed 1 COMMIT
bun packages/rove/scripts/review-feedback.ts mark OUTCOME_ID false-positive 1 "test and result"
bun packages/rove/scripts/review-feedback.ts mark OUTCOME_ID regression - ISSUE_URL
```

Forwarded `land --verify` refuses with `VERIFY_UNSUPPORTED` before any publish
request. Use `verify` on the target machine separately. A dry run still only
probes the destination.

## Follow a review in Rove

Open the author's session and expand the children in the Web rail or TUI sidebar.
Each review is a new, independently addressable conversation on the author's
checkout. Click the row to inspect tool activity or ask a follow-up. The title
reports the role, engine and revision, then the verdict. Nested tasks use
Rove's existing top-level ancestry. Expand a folded parent to see older rounds.

- A direct `rove api verify --task-id ID` requests three specialists for
  correctness, architecture and regression. With `--if-risky`, L0 skips, L1 gets
  one combined reviewer and L2 gets all three. `land --verify` uses that selective
  path on a clean local branch. A PR goes through pre-pr and the hosted unit-gate
  separately.
- Candidates go to a fresh validator on the reviewing engine. It must account
  for every candidate, including rejections. Only confirmed findings reach the
  final verdict and repair prompt. A missing, malformed or timed-out answer
  fails verification. The timeout applies per session. Open sessions remain
  available after the command returns, including after an error.
- With `--repair`, a confirmed BLOCK sends the actionable findings to the
  author. When an external caller receives a done report for a new clean commit
  before the timeout, Rove reviews it once, returning `reReview`. The original
  BLOCK still stops land. Run land again on the new revision. Self-delivery,
  forwarded and multi-repository repairs do not wait for a report.
- `sessions` holds child IDs and their verdicts. `decisions` points to
  `candidates` by one-based index. Outcomes keep the same evidence. Usage from
  interactive engines is limited to counters available on final responses.

### Reviewer instructions

The versioned `rove-review/v2` policy adapts the actionable, introduced-defect
criteria of [Codex's rubric](https://github.com/openai/codex/blob/640a5d9e2442628656617620ff45059c2c2aacc2/codex-rs/prompts/templates/review/rubric.md)
and independent rechecking from [Claude Code's review plugin](https://github.com/anthropics/claude-plugins-official/blob/c976f697a0dd0ea98e9836908c6954f490674239/plugins/code-review/commands/code-review.md).
It retains Rove's repository exploration and evidence schema.
Projects can add review priorities in `.rove/review/SKILL.md` at the checkout
root. The first 4,000 characters of a regular file are included as data,
without executing scripts or following symlinks. For example, ask reviewers
to trace errors through both local and forwarded verbs. Reviewer prompts,
diff excerpts and responses persist in engine history. The project can read
the review history through normal session access.

Reviews use shared-directory child sessions. As with any such session,
land retains the checkout and branch while other sessions share them.
Inspect the returned `worktree` and `branchKept` fields. Do not assume
that a successful merge closed the reviewers or removed their files.
