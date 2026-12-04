# Task Lifecycle: Delete Keeps the Branch, Archive Removed

> Design record for issue #29 (2026-08-15), **superseded by issue #75
> (2026-08-29).** Direction: **the task list is a workbench, not an archive —
> git is the durable record.** A task row exists while there is live work; once
> the work is merged, the row should get out of the way and the branch stays
> behind as history. The original design kept `archive` as an internal GC
> state; issue #75 removed the concept entirely.
>
> **Archive is back as a hide-only flag.** `rove api archive` now hides a task
> and its children from the sidebar and the default `list` without stopping a
> session or touching the worktree, unlike the archive described below, which
> stopped hosted sessions. `delete` stays the verb that ends a task. See
> `archive` in [`docs/API.md`](../API-LIFECYCLE.md#lifecycle).

## 1. The changes

1. **`delete` keeps the branch by default.** Removing a task destroys the
   worktree and the index entry; the git branch survives unless the caller
   passes `--delete-branch` (the same opt-in flag `land` already has).
2. **`archive` is removed as a user concept and as a task field.** There is no
   archived state, no Archived sidebar view, no `a` chord, and no `archive`
   verb. The recommended path is: land (or merge via PR) → the worktree is
   cleaned up automatically → the row disappears from the sidebar. Auto-GC is
   a follow-up issue; this document is its contract.
3. **The sidebar filters by repo context** (a pure view-layer filter — no
   session or grouping entity is persisted).

## 2. Why delete must not delete the branch

Before this change `task-deletion.ts` hard-coded `deleteBranch: true`. In the
squash-merge workflow the branch usually *survived anyway* — but only because
`git branch -d` refuses a branch that looks unmerged (squash merges never make
branch commits ancestors of main), and the coordinator swallows that failure.
Branch survival was an accident of `-d`'s safety check, not a design
guarantee. Two consequences:

- A `merge`-strategy land followed by delete **did** silently drop the branch.
- `--force` delete escalated to `git branch -D`, which deletes unmerged
  branches — a force-delete of a dirty worktree also destroyed the only copy
  of the work's history.

The new contract:

- `delete` → worktree gone, index entry gone, **branch stays**. Always.
- `delete --delete-branch` → also `git branch -d` (or `-D` under `--force`).
  git can refuse that: `-d` will not drop a branch whose commits the base
  cannot reach, and neither spelling touches a branch some other worktree
  still has checked out. The delete stays best-effort — a refused branch never
  fails the removal — but it is no longer silent: `~/.rove/daemon.log` gets a
  `branch kept task <id> branch=<name> — git refused the delete: <git's own
  reason>` line just before the `removed …` line. Without it that `removed …
  branch=<name>` line read as confirmation the branch had gone with the
  worktree.
- `--force` continues to mean "I accept losing uncommitted work in the
  worktree". It never implies `--delete-branch`; the two escalations are
  orthogonal and must be requested separately.
- Dirty-worktree refusal is unchanged: a dirty worktree still requires
  `--force`.

## 3. Removed task state → internal GC state

### 3.1 What archive was

`task.archived: boolean` + a sidebar "Archived" view + the `a` chord + the
`archive` verb. Archiving stopped hosted sessions but kept worktree, branch,
and history. It was a manual "I'm done with this row" gesture that users had
to remember to perform — the workbench filled up with merged tasks until
someone swept.

### 3.2 Target state

The row leaves the workbench **automatically** when the work is provably
merged and the worktree holds nothing unmergeable:

```mermaid
stateDiagram-v2
    [*] --> Active : task created
    Active --> Active : work / commits / PR open
    Active --> Settled : land succeeds
    Active --> Settled : daemon detects branch merged into base\n(PR-state judgment, worktree clean)
    Settled --> GCed : auto-remove worktree,\nrow leaves sidebar
    GCed --> [*]
    note right of Settled
        branch is NEVER deleted by GC —
        git history is the durable record
    end note
    note right of Active
        dirty worktree or open PR
        always pins the row to Active
    end note
```

Trigger sources:

- **Land success** (`task.land`): the merge just happened locally, so the
  answer is authoritative. Removing the worktree is already the default for
  a settled task (`--remove-worktree=false` opts out), so the cleanup half is
  done.
- **Daemon detection**: a task whose PR merged on the forge (the user merged
  in the browser, or an agent landed it from another checkout). The daemon
  already polls PR status (`pr-status-collector.ts`); a `merged` PR + a clean
  worktree marks the task settled.

### 3.3 Merge detection must not use merge-base

Rove's default workflow squash-merges (`gh pr merge --squash`), which never
makes branch commits ancestors of main — `git merge-base --is-ancestor` is a
**false negative for every squash-merged branch**. The judgment must reuse
the existing staleness rubric
([`orchestrator/worktree/staleness.ts`](../../packages/rove-core/src/orchestrator/worktree/staleness.ts)),
whose signal cascade was built for exactly this:

```mermaid
flowchart TD
    A[task with worktree] --> B{worktree dirty?}
    B -- yes --> ACT[active — never GC]
    B -- no --> C{PR state via gh\nparseGhPrList}
    C -- open --> ACT
    C -- merged --> M[merged — GC eligible]
    C -- none/unknown --> D{0 commits ahead\nof base?}
    D -- yes --> M
    D -- no --> F[fresh/stale — never auto-GC]
    M --> G[remove worktree\nclear worktreePath\nrow leaves sidebar\nbranch stays]
```

`judgeWorktree` verdict `merged` (reason `prMerged` or `inMain`) is the GC
gate. Verdicts `stale` (closed PR, idle age) are deliberately **not** GC
triggers: abandoned work is a user decision, not a janitor's.

### 3.4 What GC does — and does not — touch

| Resource | GC action |
|---|---|
| Worktree directory | removed (`worktrees.remove`, never forced — a dirty tree aborts GC) |
| `task.worktreePath` | cleared (`clearWorktreePath`, already exists for out-of-band removal) |
| Sidebar row | disappears from the workbench view |
| Git branch | **kept, always** |
| Engine transcript/history | kept (engine store is keyed by worktree path; the archived-history preview already reads it after worktree removal) |
| Hosted sessions | stopped (same teardown delete performs today) |

A settled task is dropped from `tasks.json` entirely; the branch remains in
git and can be re-adopted if needed.

### 3.5 Compatibility

- `rove api archive` was removed in issue #75. Use `delete` to reclaim the
  worktree while keeping the branch.
- The sidebar Archived view was removed.
- The `a` chord was freed.

### 3.6 Follow-up scope

Auto-GC (the daemon sweep + land-default cleanup) is intentionally **not**
shipped with this change — it lands as its own issue with:

1. A daemon collector tick that evaluates `judgeWorktree` per task (reusing
   the PR-status collector's cached `gh` data — no new polling).
2. Land success marking the task settled + scheduling worktree removal.
3. A settings escape hatch (`lifecycle.autoGc: false`) for users who want
   manual control.

## 4. Repo context filter (sidebar)

A pure view-layer filter over the tree sidebar: pick one project and the tree
shows only that project's rows. No persistence, no session entity, no
grouping model change — `buildTreeRows` input is filtered before shaping. The
filter chip renders in the sidebar; clearing it restores the full tree.
Keybinding: **TBD** — no chord is bound today. The former `ctrl+p` project-
filter chord was revoked in `docs/design/keybinding-decisions.md` because the
session model is heading toward repo-set grouping, not a single-repo cycle.
