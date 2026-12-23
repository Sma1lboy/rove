# Checkpoints

After every engine turn that changes files in a managed worktree, Rove saves a checkpoint ref (`refs/rove/checkpoints/<task>/<n>`, keeping the newest 100). Checkpoints capture tracked edits and untracked files (not gitignored files, submodules, or directory sessions) without moving your branch or `HEAD`.

![Each file-changing engine turn saves a checkpoint ref without moving HEAD, and rewind snapshots current files as undo before restoring an earlier checkpoint](assets/sessions/worktree-checkpoints.svg)

```bash
rove api checkpoint-list --task-id ID   # oldest first
rove api checkpoint --task-id ID        # snapshot now
rove api rewind --task-id ID --to 3     # restore worktree files to checkpoint 3
```

`rewind` snapshots the current state first (`undo.n`) so you can undo the rewind, leaves your branch and conversation alone, and refuses with `TASK_BUSY` while any engine in that directory is running (`--force` overrides). Child sessions share their owner's checkpoint history (`workspaceTaskId`).

Rove refuses to checkpoint or rewind (`CHECKPOINT_REFUSED`) when the directory isn't the root of its git work tree, when a rebase, `git am`, merge, cherry-pick, revert or bisect is in progress, or when the index has unresolved conflicts. A nested repository without a commit is left out of the checkpoint and named in `uncaptured`. An automatic turn checkpoint is skipped and logged to `daemon.log`.

In the web Diff panel, the **This turn** scope shows one turn from these checkpoints: the work since the newest checkpoint while the engine is still editing, otherwise the last turn on its own. A `git pull` or rebase from an earlier turn stays out of it. **Pick a turn…** in the same menu shows any earlier turn. Before the first checkpoint it says there is none yet.

Inspect or restore directly with git:

```bash
git for-each-ref refs/rove/checkpoints/<task>
git diff refs/rove/checkpoints/<task>/3
git restore --source=refs/rove/checkpoints/<task>/3 -- path/to/file
```

Deleting the session removes its checkpoint refs unless a surviving child inherits them.
