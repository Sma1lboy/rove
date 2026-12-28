# Orchestrating many agents

Run several agents in parallel from a shell or from inside a Rove session. When an agent spawns workers with `rove api`, Rove records the spawning tab as each worker's **dispatcher** so results route back automatically.

![A dispatcher session fans out parallel isolated worktrees with rove api add --count N, workers report back to the dispatcher tab with rove api report or bare send, and collect, land, and delete merge the winner and clean up losers](assets/automation/orchestration-overview.svg)

## Pick the right isolation level

To make one engine the orchestrator without changing its default, register it twice ([One CLI, several roles](./ENGINES-CUSTOM.md#one-cli-several-roles)).

![Spawning work chooses an isolation level from a fresh worktree off main, a child worktree off the current branch, a shared-directory child conversation, or a split pane](assets/automation/orchestration-isolation.svg)

| Goal | Use | Why |
|---|---|---|
| Independent parallel attempts | `add --no-parent --count N` | Own worktree and branch from repo base |
| Sub-work on current branch | `add` inside the session | Own worktree from parent's committed tip |
| Second opinion on same files | `add --no-worktree` | Separate conversation sharing the working tree |
| Different engine on same files | `add --no-worktree --command <eng>` | Child uses its own engine |
| Logs or tests beside work | `pane-open` split | Layout only, no isolation |

Deleting a parent promotes its children; `delete --cascade` removes the whole subtree.

**Never use `git stash` in a managed worktree.** Git shares `.git/refs/stash` across all linked worktrees, so parallel sessions can pop or drop each other's stashes. Commit instead.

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

## In this section

- [Fan out and fan in](ORCHESTRATION-FAN-OUT.md)
- [Report back](ORCHESTRATION-REPORTS.md)
- [Batch operations](ORCHESTRATION-BATCH.md)
- [Workflows](ORCHESTRATION-WORKFLOWS.md)
- [Write a workflow script](ORCHESTRATION-WORKFLOWS-SCRIPT.md)
- [Continue a workflow](ORCHESTRATION-WORKFLOWS-RESUME.md)

## See also

- [API reference](API.md)
- [Concepts](CONCEPTS.md)
- [Sessions](SESSIONS.md)
- [Routines](ROUTINES.md)
