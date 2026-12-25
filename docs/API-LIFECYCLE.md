# Lifecycle and worktrees

Verbs for publishing, landing, syncing, archiving, and deleting sessions, plus managing worktrees and checkpoints.

## lifecycle

- `publish --task-id ID [--remote NAME]`: pushes the branch of every repository in the session (default `origin`) and opens or finds a GitHub PR for each (`{ branch, pushed, pr, prError?, repos }`). `repos` has one `{ name, branch, pushed, pr, prError?, error?, unchanged? }` per repository; `unchanged` means it has no commits to push. The top-level fields describe the first repository. Fails with `PUSH_FAILED` only when nothing was pushed.
- `land --task-id ID [--dry-run] [--verify] [--repo NAME] [--strategy merge|squash] [--delete-branch] [--remove-worktree=false]`: merges branch into base repo's current branch. **Removes the worktree by default** (keeps branch unless `--delete-branch`, which requires worktree removal). `--dry-run` checks eligibility and `ahead` without writing, and lists the branch's pull requests in `prs`. Multi-repo sessions probe all repos first, stop at first conflict, and resume cleanly on re-run (`--repo NAME` targets one repo).
- `sync --task-id ID [--repo NAME]`: merges base branch into the session worktree (`{ baseRef, alreadyCurrent, repos? }`). Refuses dirty trees (`SYNC_WORKTREE_DIRTY`); leaves conflicts in place (`SYNC_CONFLICT`). With several repositories, the error names each one that failed.
- `delete (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--delete-branch] [--delete-remote] [--cascade] [--wait]`: removes session and worktree asynchronously (`--wait` resolves to `removed`/`failed`/`pending`; `--force` required on dirty worktrees). **Branches stay by default:** `--delete-branch` deletes local branch (`-d`, or `-D` with `--force`); **`--delete-remote` permanently deletes the remote branch** (and closes open PRs). Both branch flags imply `--wait`. Children are promoted unless `--cascade` is passed. When another session keeps the folder, it takes over the checkpoints; `checkpointsLeft` lists those that could not be moved (`count` is `null` when unknown).
- `archive (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--promote-children] [--dry-run]` / `unarchive (--task-id ID | --task-ids a,b,c | --group GROUPID) [--only a,b,c] [--adopt a,b,c]`: hides/restores sessions and stops processes on archive while keeping worktrees and transcripts. A session that is working, waiting on you, holding a queued prompt or running a background command is refused with `TASK_BUSY`; `--force` stops it. `--promote-children` archives only the parent and returns `promoted`, the children it moved up; `unarchive --adopt` puts them back until the daemon restarts, except one moved to another parent or workspace since. `--dry-run` changes nothing and lists what would stop, what would be refused and which engine could not reopen its conversation; `backgroundUnknown` marks a session whose engine does not say whether a background command is still running, which does not refuse the archive. `archive` returns `changed`, the sessions it hid; pass that list to `unarchive --only` to undo it exactly.

## worktree

- `ensure-worktree --task-id ID`: materializes worktree without starting an engine (`{ worktreePath }`).
- `remove-worktree --task-id ID [--force]`: deletes worktree directory while keeping session row and branch (`--force` saves a salvage ref first).
- `checkpoint-list --task-id ID`: lists up to 400 file-only worktree checkpoints (`refs/rove/checkpoints/<workspaceTaskId>/<n>`).
- `checkpoint --task-id ID`: takes a file-only checkpoint now (`{ created, checkpoint, uncaptured? }`).
- `rewind-preview --task-id ID --tab TAB (--message REF | --undo ID) [--include-hand]`: what `rewind` would take back, changing nothing.
- `rewind --task-id ID --tab TAB (--message REF | --undo ID) [--only files|conversation] [--include-hand] [--expect TOKEN]`: takes the session's own file changes and its conversation back to before a message (`.ref` in `read-output`), or takes a rewind back. See [Go back to a message](WORKTREES-REWIND.md).
- `fork-from --task-id ID --tab TAB --message REF [--through]`: starts a new session with the conversation up to a message and the files as they were then; `--through` keeps the message and its answer. See [Fork from a message](WORKTREES-FORK-MESSAGE.md).
- `rewind --task-id ID --to N [--force]`: restores every worktree file to checkpoint `N` (checkpoints current state first as `undo.n`; refuses busy sessions unless `--force`).
- `export-branch --task-id ID`: fetches a LayerFS session's git branch from its mount into the host repo (`{ branch, commit }`).
- `worktree-usage [--task-id ID] [--idle-days N] [--merged]`: reports disk usage (`bytes`, `ignoredBytes`) for owned worktrees, largest first; pre-warmed spares are reported apart under `pool`.
- `worktree-reclaim (--merged | --idle-days N) [--dry-run]`: removes clean idle/merged worktrees (never forces; skips busy/dirty/multi-repo/shared checkouts) and deletes all pre-warmed spares.
- `discover-adoptable --repo PATH`: lists untracked git worktrees (`{ worktrees, unreadable }`; excludes primary checkout).
- `adopt --repo PATH --worktree PATH [--branch B] [--command CMD] [--title T]`: imports an existing git worktree as a session.
