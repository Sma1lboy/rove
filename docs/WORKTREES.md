# Managing worktrees

Managed sessions run in isolated git worktrees so parallel agents never touch each other's files. Use the Worktrees page (`ctrl+q`, then `x`) or `rove api worktree-*` commands to inspect, land, checkpoint, and clean them up.

For concepts, see [Concepts](CONCEPTS.md). To start or adopt a session, see [The TUI](TUI.md#creating-a-task).

## Where worktrees live and branch names

Managed worktrees default to `~/.rove/worktrees/<repo-basename>-<hash>/<slug>`. Change the root in **Settings → General → Worktree location** (`$project_dir` expands to each workspace's root). Remote SSH workspaces use `<project>/.rove/worktrees/<slug>`.

- **Branch naming:** derived from the session title, matching the repo's dominant prefix (`feat/`, `fix/`, `chore/`) or bare kebab-case (capped at 32 characters, with `-2`/`-3` on collision). Override with `--branch`, `rove api update --branch`, or `b` in the sidebar. A `new-task` placeholder branch renames automatically once the session gets a real title (unless it already has an upstream).
- **Move to another workspace:** use **Move to project…** in the row menu or `rove api update --task-id ID --project PATH`. This regroups sidebar rows without moving the checkout, branch, or running engine; children follow their parent.
- **Cloned ignored directories:** on macOS APFS, new local worktrees copy-on-write clone `node_modules` (including `packages/*/node_modules`), `.venv`, `target`, and `.build` before `.rove/init.sh` runs. Disable with `worktree.cloneIgnored` or customize with `.rove/clone-dirs` ([Configuration](CONFIGURATION.md#cloned-ignored-directories)).

## Fork a task with its uncommitted work

Forking clones a session's entire worktree (modified, staged, untracked, and gitignored files) onto a new branch rooted at the original's `HEAD`. Neither side shares state afterwards.

```bash
rove api add --fork <task-id> --command claude --prompt "try the other approach"
```

In the TUI and web client, quick-fork (`ctrl+a` `f`) does the same when the base stays on the original branch.

Forks use filesystem copy-on-write clones (APFS, btrfs, XFS) with no full-copy fallback. When cloning is unsupported, or on directory, multi-repo, or remote SSH sessions, `add --fork` fails with `FORK_UNSUPPORTED` and the UI falls back to a normal branch start. In-progress git operations (half-done merge/rebase) are not copied.

## Worktrees page

Press `ctrl+q`, then `x` to open the Worktrees page (`↑`/`↓` select, `l` land, `d` delete, `esc`/`q` exit). It lists non-main branch worktrees across all saved local workspaces.

| Badge | Meaning |
|---|---|
| `rove` | Lives under a Rove worktree root (not necessarily tracked) |
| `dirty` | Modified, staged, or untracked files (`git status --porcelain`) |
| `on remote` / `not pushed` | Whether the branch exists on `origin` |
| `remote unknown` | Remote check unavailable or timed out |
| `PR open` / `merged (PR)` / `PR closed` | GitHub PR state for the branch |
| `in main` | Zero commits ahead of the default branch |
| `stale` | No stronger signal and untouched for over 14 days |

`dirty` reflects `git status --porcelain` only. Deletion also checks gitignored files under 64 MB (such as `HANDOFF.md` or `.scratch/`), so a clean-looking row can still require force-delete.

Adopt an untracked worktree via **New session → Adopt Worktree** or `rove adopt` before landing it. Remote and PR badges never bypass the dirty check.

## Land a tracked branch

Landing merges a tracked session's branch (`--no-ff`) into the branch currently checked out in the base workspace:

1. Ensure the base checkout is on the target branch with a clean working tree.
2. Select the worktree and press `l`, then confirm.

Rove refuses if the worktree is untracked, the base is dirty or detached, or the branch has no commits ahead. On conflict, Rove aborts the merge and lists conflicting paths.

A successful land removes a clean worktree and keeps the git branch. Keep the worktree with `rove api land --remove-worktree=false`. Multi-repo sessions (`add --repo A --repo B`) check every repo first, merge in order, stop at the first conflict, and remove worktrees only after all repos land (`rove api sync` merges each repo's base into its worktree).

### Landing with `--delete-branch`

Before `land --delete-branch` deletes a branch with no other reachable ref (for example after `--strategy squash`), Rove saves its tip to `refs/rove/salvage/<branch>-<timestamp>` (returned as `branchAnchor`):

```bash
git log refs/rove/salvage/<branch>-<timestamp>
git branch <recovered-name> refs/rove/salvage/<branch>-<timestamp>
```

If the worktree could not be removed (dirty tree, ignored work, or `--remove-worktree=false`), the branch is kept too (`branchKept`).

## Remove and reclaim worktrees

Select a worktree and press `d`, then confirm. Removing a clean Rove worktree deletes the working directory and keeps the session record, branch, and transcripts (reopening the session can recreate the worktree from the branch). Rove refuses to delete directory-session roots, base checkouts (`BASE_CHECKOUT`), or the caller's own worktree (`CALLER_WORKTREE`).

From a shell:

```bash
rove api remove-worktree --task-id ID [--force]
rove api worktree-usage --merged --idle-days 14
rove api worktree-reclaim --merged --dry-run
rove api worktree-reclaim --merged
```

`worktree-reclaim` removes clean cleanup candidates while keeping sessions and branches. It never forces: dirty checkouts, busy engines, multi-repo sessions, shared directories, and your current worktree are skipped.

The daemon warns attached TUIs when a worktree disk drops below 5 GB free (reminds every 6 hours; resets above 8 GB).

### When git removes the worktree but not its directory

If a read-only cache or external process prevents unlinking a path inside the tree, `git worktree remove` deregisters the worktree but leaves the directory behind. Rove marks the removal done, logs the leftover path in `~/.rove/daemon.log`, and leaves deletion to you so nothing unexpected is removed.

On Windows, Rove terminates the session's process tree before running `git worktree remove`; a remaining `Permission denied` error means an external tool holds a file open.

## Force-remove a dirty worktree

**Force-deleting permanently removes uncommitted, untracked, and gitignored files from the worktree directory.** The git branch is kept.

Dirty removal is always two-stage:

1. Press `d` and confirm normal deletion.
2. Rove refuses if tracked, untracked, or gitignored entries under 64 MB exist (or if `git status --ignored` fails to run), listing the first 10 paths.
3. Confirm **Force delete worktree?** only after verifying nothing important is at risk.

### Recovering work a force delete destroyed

Before any forced deletion in a reachable git repo, Rove snapshots modified, untracked, and gitignored entries up to 64 MB per top-level entry into `refs/rove/salvage/<branch>-<timestamp>`. Entries over 64 MB (such as `node_modules/` or `dist/`), submodules, nested worktrees, and unreachable repos are not captured.

List and restore salvage snapshots from the owning repo:

```bash
git for-each-ref refs/rove/salvage
git show refs/rove/salvage/<branch>-<timestamp>
git restore --source=refs/rove/salvage/<branch>-<timestamp> -- path/to/file
git update-ref -d refs/rove/salvage/<branch>-<timestamp>   # delete when no longer needed
```

The exact ref and recovery commands are also logged in `~/.rove/daemon.log` ([Troubleshooting](TROUBLESHOOTING.md#who-deleted-my-task)).

## Checkpoints

After every engine turn that changes files in a managed worktree, Rove saves a checkpoint ref (`refs/rove/checkpoints/<task>/<n>`, keeping the newest 100). Checkpoints capture tracked edits and untracked files (not gitignored files, submodules, or directory sessions) without moving your branch or `HEAD`.

```bash
rove api checkpoint-list --task-id ID   # oldest first
rove api checkpoint --task-id ID        # snapshot now
rove api rewind --task-id ID --to 3     # restore worktree files to checkpoint 3
```

`rewind` snapshots the current state first (`undo.n`) so you can undo the rewind, leaves your branch and conversation alone, and refuses with `TASK_BUSY` while any engine in that directory is running (`--force` overrides). Child sessions share their owner's checkpoint history (`workspaceTaskId`).

Inspect or restore directly with git:

```bash
git for-each-ref refs/rove/checkpoints/<task>
git diff refs/rove/checkpoints/<task>/3
git restore --source=refs/rove/checkpoints/<task>/3 -- path/to/file
```

Deleting the session removes its checkpoint refs unless a surviving child inherits them.

## LayerFS tasks (experimental)

On Linux with Docker, `rove api add --workspace layerfs` mounts a [LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs) sandbox container instead of a git worktree.

Set `experimental.layerfs` in `state.json` to an env file defining `LAYERFS_CLI`, `LAYERFS_NODE`, `LAYERFS_HOME`, `LAYERFS_STORE_PATH`, and `LAYERFS_IMAGE`. Passwordless `sudo -n` is required (`LAYERFS_NEEDS_ROOT` otherwise). Build steps: [workspace-runner.md](design/workspace-runner.md#layerfs-backend-experimental).

Key differences from git worktrees:

- **Manual checkpoints:** engine hooks inside the container do not reach the daemon. Run `rove api checkpoint` yourself; close terminals first before `rewind` (`WORKSPACE_BUSY`).
- **Exporting commits:** run `rove api export-branch` to copy the sandbox branch to the host repo before pushing or landing.
- **Container environment:** the engine CLI and credentials must exist inside the container image.
- **No persistence across Docker restarts:** restarting Docker or the host ends the sandbox and drops uncommitted work (committed LayerFS state stays in the store).

## Troubleshooting

- **Land says worktree is not tracked:** adopt it first or merge manually.
- **Land refuses a dirty base checkout:** commit changes in the base checkout rather than using `git stash` (the stash stack is shared across all linked worktrees).
- **Land reports conflicts:** Rove has already aborted the merge; resolve manually and retry.
- **A removed row returns:** check `~/.rove/daemon.log` for git lock or permission errors.
- **Remote state says unknown:** check `git remote -v`, network access, and `gh auth status`.
