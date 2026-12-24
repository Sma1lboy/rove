# Report back

Workers send results back to their dispatcher automatically so coordinators act on arrivals instead of polling in a loop.

![A dispatcher sends an armed prompt to a worker, which reports back with rove api report or bare send, while silent failure turns missing and raises an Inbox alert](assets/automation/orchestration-reports.svg)

## Report back without polling

Do not poll workers in a loop. Every `send` consumes a turn on the receiver; let outcomes arrive in your chat:

- **Armed prompts** (`send --expect-report` or `add --require-report`): worker runs `rove api report --delivery d-<n> ...`. Rove posts one `[ROVE REPORT]` line into the dispatcher's tab.
- **Usage or billing limits:** Rove posts one `[ROVE WORKER]` notice into the dispatcher's tab when a worker hits a limit.
- **A worker that waits for an answer or stops on an error:** after 5 seconds Rove posts one `[ROVE WORKER]` line naming the session, the tab, what it asks when the engine says so, and the command that shows its screen; for a signed-out engine, the sign-in command. A line the dispatcher has not received yet is withdrawn if the wait ends first.
- **While the dispatcher is busy:** a line from Rove waits until the dispatcher's turn ends, also when it sits at a menu or a permission prompt. Lines that arrive meanwhile are delivered together as one message. A waiting line survives a daemon restart; `rove api deliveries` has the report either way.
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

`outcome` is `done`, `partial`, `blocked`, or `failed`. If the turn ends without reporting, crashes, or sits idle for 10 minutes, the delivery turns `missing` and raises an Inbox alert. Read past ticks with `rove api deliveries --task-id <id> --limit 5`, or every session's last 24 hours with `rove api deliveries --since-days 1`.
