# Orchestrating many agents

Run several agents in parallel from a shell or from inside a Rove session. When an agent spawns workers with `rove api`, Rove records the spawning tab as each worker's **dispatcher** so results route back automatically.

## Pick the right isolation level

```text
new Session         → own worktree + own branch (safe parallel work)
child, own worktree → own worktree cut from parent's branch tip (`add` inside session)
child, shared dir   → own conversation, SAME files (`add --no-worktree`)
split pane          → layout only, shares terminal directory (`pane-open`)
```

| Goal | Use | Why |
|---|---|---|
| Independent parallel attempts | `add --no-parent --count N` | Own worktree and branch from repo base |
| Sub-work on current branch | `add` inside the session | Own worktree from parent's committed tip |
| Second opinion on same files | `add --no-worktree` | Separate conversation sharing the working tree |
| Different engine on same files | `add --no-worktree --command <eng>` | Child uses its own engine |
| Logs or tests beside work | `pane-open` split | Layout only, no isolation |

Deleting a parent promotes its children; `delete --cascade` removes the whole subtree.

**Never use `git stash` in a managed worktree.** Git shares `.git/refs/stash` across all linked worktrees, so parallel sessions can pop or drop each other's stashes. Commit instead.

## Fan out

Use `--count` for identical attempts or `--agents` for a mixed fleet (hard cap: 10 from CLI, 5 from TUI fork `ctrl+a` `f`):

```bash
rove api add --repo "$PWD" --count 3 \
  --prompt "Simplify the auth flow. Commit when tests pass."

rove api add --repo "$PWD" --agents claude:2,codex:1 \
  --prompt "Simplify the auth flow. Commit when tests pass."
```

Each sibling gets its own worktree, branch, shared `groupId`, and `#i/N` title. Put the full brief and "commit your work" in `--prompt`; workers start cold without your conversation history. Stick to 3–4 attempts and one level of fan-out.

## Orient with `context`

Read live fleet state before acting instead of relying on memory:

```bash
rove api context --repo "$PWD" --text
```

Rows sort by urgency (`waiting-on-you`, `landing`, `ready-for-review`, `working`, `unknown`) derived from reports, PR checks, and live engine activity. Omit `--text` for JSON.

Long-running workers can publish a non-interrupting status line with `rove api update --progress "running e2e suite"`, which shows on their `context --text` row.

## Report back without polling

Do not poll workers in a loop. Every `send` consumes a turn on the receiver; let outcomes arrive in your chat:

- **Armed prompts** (`send --expect-report` or `add --require-report`): worker runs `rove api report --delivery d-<n> ...`. Rove posts one `[ROVE REPORT]` line into the dispatcher's tab.
- **Usage or billing limits:** Rove posts one `[ROVE WORKER]` notice into the dispatcher's tab when a worker hits a limit.
- **Unarmed prompts:** worker runs one bare `send` (no `--task-id`), routed automatically to its dispatcher:

```bash
rove api send --prompt "succeeded: auth simplified (branch fix/auth-simplify)"
```

Key rules:

- **Include the branch name** so the coordinator can `land` it.
- **`succeeded:` requires commits.** Bare `succeeded:` from a branch with 0 commits fails with `EMPTY_SUCCESS_REPORT` (pass `--allow-empty` only when no code change was expected).
- **Verify CI and diffs.** Check `.task.prStatus.checkState == "passing"` (`get-task`) and inspect `collect` or `git diff` before merging.
- **Re-parent a session** with `rove api update --task-id A --parent B` (`--parent none` detaches).
- **Peer messages:** any session can message another via `send --task-id <id> --tab tab-N`, passing shared local file paths (logs, screenshots, diffs).

## Unattended loops: armed reports

Arm scheduled or standing turns so Rove flags missing reports instead of letting silent failures slip by:

```bash
rove api send --task-id <id> --expect-report --prompt-file tick.md
# Or arm every future turn on the session:
rove api update --task-id <id> --require-report on
```

The agent closes the turn with:

```bash
rove api report --delivery d-41 --outcome done \
  --summary "Merged 2 PRs, fixed flaky test" \
  --evidence "PR #88" --next "Check nightly job"
```

`outcome` is `done`, `partial`, `blocked`, or `failed`. If the turn ends without reporting, crashes, or sits idle for 10 minutes, the delivery turns `missing` and raises an Inbox alert. Read past ticks with `rove api deliveries --task-id <id> --limit 5`.

## Fan in

Compare, merge the winner, and clean up the round:

```bash
rove api collect --task-ids <a>,<b>,<c> --pretty
rove api land --task-id <winner>
rove api delete --group <groupId> --wait
```

- `land` merges into the base repo's current branch, refuses a dirty base checkout, aborts cleanly on conflicts, and removes the winner's worktree by default.
- `delete --wait` removes worktrees while keeping git branches (pass `--delete-branch` to drop local branches too). With `--group`, one dirty sibling is reported without aborting the rest.

## Batch operations

Six verbs accept `--task-ids a,b,c` (and `--group`) concurrently in one call: `collect`, `update`, `interrupt`, `archive`, `unarchive`, and `delete`.

Run mixed verbs over one daemon call with `rove api batch`:

```bash
rove api batch --ops '[
  {"id":"status","verb":"list","params":{"status":"in_progress"}},
  {"id":"ports","verb":"ports","params":{"all":true}}
]'
```

| Flag | Values | Default | Purpose |
|---|---|---|---|
| `--ops` | JSON array or NDJSON | none | Up to 100 `{ verb, params?, argv?, id? }` ops |
| `--file` | Path or `-` | stdin | Read ops from file or stdin |
| `--concurrency` | `1`–`32` | `8` | Parallel ops cap |
| `--sequential` | flag | off | Run ops one by one in order |
| `--stop-on-error` | flag | off | Sequential; halt on first failure, skip rest |

Returns `{ ok, count, succeeded, failures, skipped?, results }` in input order. Nested `batch` and streaming verbs (`watch`, `pane-graphics`) are refused.

## Failure modes

- **Quiet worker:** check `get-task` and `read-output` before marking failed, then nudge with `send`.
- **Missing dependencies in fresh worktrees:** commit `.rove/init.sh` so every new worktree installs dependencies before the engine starts ([Configuration](CONFIGURATION.md)).
- **`EMPTY_BRANCH` on `land`:** worker passed tests without committing; tell it to commit first.
- **`NO_ENGINE_TAB` / `ENGINE_NOT_RUNNING` on `send`:** target a specific tab with `--tab tab-N` or inspect with `rove api inspect`.

## End-to-end example

```bash
# 1. Fan out three attempts
rove api add --repo "$PWD" --count 3 \
  --prompt "Fix flaky test/sync.test.ts. Run 20x and commit when green."

# 2. Check progress and diffstats
rove api collect --repo "$PWD" --pretty

# 3. Inspect the best candidate
rove api get-task --task-id <winner>
git -C <worktreePath> diff main...HEAD

# 4. Merge winner and remove losers' worktrees
rove api land --task-id <winner>
rove api delete --task-id <loser1> --wait
rove api delete --task-id <loser2> --wait
```

## See also

- [API reference](API.md)
- [Concepts](CONCEPTS.md)
- [Sessions](SESSIONS.md)
- [Routines](ROUTINES.md)
