# Remove and reclaim worktrees

Free disk space by removing finished worktrees while keeping session records, git branches, and salvage snapshots for dirty trees.

![Removing a clean worktree deletes only the directory while keeping the session and branch, whereas a dirty tree refuses first and snapshots to refs/rove/salvage on force](assets/sessions/worktree-remove.svg)

## Remove and reclaim worktrees

Select a worktree and press `d`, then confirm. Removing a clean Rove worktree deletes the working directory and keeps the session record, branch, and transcripts (reopening the session can recreate the worktree from the branch). Rove refuses to delete directory-session roots, base checkouts (`BASE_CHECKOUT`), or the caller's own worktree (`CALLER_WORKTREE`).

From a shell:

```bash
rove api remove-worktree --task-id ID [--force]
rove api worktree-usage --merged --idle-days 14
rove api worktree-reclaim --merged --dry-run
rove api worktree-reclaim --merged
```

`worktree-reclaim` removes clean cleanup candidates while keeping sessions and branches. It never forces: dirty checkouts, busy engines, multi-repo sessions, shared directories, and your current worktree are skipped. It also deletes every pre-warmed spare checkout no session has taken; `worktree-usage` lists those under `pool`.

The daemon warns attached TUIs when a worktree disk drops below 5 GB free (reminds every 6 hours; resets above 8 GB).

### When git removes the worktree but not its directory

If a read-only cache or external process prevents unlinking a path inside the tree, `git worktree remove` deregisters the worktree but leaves the directory behind. Rove marks the removal done, logs the leftover path in `~/.rove/daemon.log`, and leaves deletion to you so nothing unexpected is removed.

On Windows, Rove terminates the session's process tree before running `git worktree remove`; a remaining `Permission denied` error means an external tool holds a file open.

## Force-remove a dirty worktree

**Force-deleting permanently removes uncommitted, untracked, and gitignored files from the worktree directory.** The git branch is kept.

Dirty removal is always two-stage:

1. Press `d` and confirm normal deletion.
2. Rove refuses if tracked, untracked, or gitignored entries under 64 MB exist (or if `git status --ignored` fails to run), listing the first 10 paths and what no snapshot can hold.
3. Confirm **Force delete worktree?** only after verifying nothing important is at risk.

### Recovering work a force delete destroyed

Before any forced deletion in a reachable git repo, Rove snapshots modified, untracked, and gitignored entries up to 64 MB per top-level entry into `refs/rove/salvage/<branch>-<timestamp>`. Entries over 64 MB, submodules, nested worktrees, and unreachable repos are not captured.

What is not captured, or everything if the snapshot cannot be made (a full disk, for example), is named before anything is removed: in the refusal and so in the force dialog, on stderr and as `lost` in the answer of `rove api delete` and `remove-worktree`, and in `~/.rove/daemon.log`.

Commits that no branch, tag, remote or stash holds (made on a detached HEAD, or in a rebase, cherry-pick, merge or bisect that is still open) go into the same kind of ref on every removal, forced or not. If that ref cannot be written, an unforced removal is refused. A stash belongs to the repository and stays.

Submodules that hold nothing of their own do not stand in the way of a removal. Changes, a stash, or commits no remote has in a submodule refuse it, and the refusal names the submodule: a snapshot of the worktree cannot hold them.

A locked worktree is never removed: run `git worktree unlock` first.

List and restore salvage snapshots from the owning repo:

```bash
git for-each-ref refs/rove/salvage
git show refs/rove/salvage/<branch>-<timestamp>
git restore --source=refs/rove/salvage/<branch>-<timestamp> -- path/to/file
git update-ref -d refs/rove/salvage/<branch>-<timestamp>   # delete when no longer needed
```

The exact ref and recovery commands are also logged in `~/.rove/daemon.log` ([Troubleshooting](TROUBLESHOOTING-SESSIONS.md#who-deleted-my-session)).
