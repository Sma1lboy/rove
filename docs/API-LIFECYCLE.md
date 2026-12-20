# Lifecycle and worktrees

Verbs for publishing, landing, syncing, archiving, and deleting sessions, plus managing worktrees and checkpoints.

## lifecycle

- `publish --task-id ID [--remote NAME]`: pushes branch (default `origin`) and opens or finds its GitHub PR (`{ branch, pushed, pr, prError? }`).
- `land --task-id ID [--dry-run] [--repo NAME] [--strategy merge|squash] [--delete-branch] [--remove-worktree=false]`: merges branch into base repo's current branch. **Removes the worktree by default** (keeps branch unless `--delete-branch`, which requires worktree removal). `--dry-run` checks eligibility and `ahead` without writing. Multi-repo tasks probe all repos first, stop at first conflict, and resume cleanly on re-run (`--repo NAME` targets one repo).
- `sync --task-id ID [--repo NAME]`: merges base branch into the session worktree (`{ baseRef, alreadyCurrent, repos? }`). Refuses dirty trees (`SYNC_WORKTREE_DIRTY`); leaves conflicts in place (`SYNC_CONFLICT`).
- `delete (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--delete-branch] [--delete-remote] [--cascade] [--wait]`: removes session and worktree asynchronously (`--wait` resolves to `removed`/`failed`/`pending`; `--force` required on dirty worktrees). **Branches stay by default:** `--delete-branch` deletes local branch (`-d`, or `-D` with `--force`); **`--delete-remote` permanently deletes the remote branch** (and closes open PRs). Both branch flags imply `--wait`. Children are promoted unless `--cascade` is passed.
- `archive (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--promote-children]` / `unarchive (--task-id ID | --task-ids a,b,c | --group GROUPID)`: hides/restores sessions and stops processes on archive while keeping worktrees and transcripts (`--force` stops busy engines; `--promote-children` archives only the parent).

## worktree

- `ensure-worktree --task-id ID`: materializes worktree without starting an engine (`{ worktreePath }`).
- `remove-worktree --task-id ID [--force]`: deletes worktree directory while keeping session row and branch (`--force` saves a salvage ref first).
- `checkpoint-list --task-id ID`: lists up to 100 file-only worktree checkpoints (`refs/rove/checkpoints/<workspaceTaskId>/<n>`).
- `checkpoint --task-id ID`: takes a file-only checkpoint now (`{ created, checkpoint, uncaptured? }`).
- `rewind --task-id ID --to N [--force]`: restores worktree files to checkpoint `N` (checkpoints current state first as `undo.n`; refuses busy sessions unless `--force`).
- `export-branch --task-id ID`: fetches a LayerFS session's git branch from its mount into the host repo (`{ branch, commit }`).
- `worktree-usage [--task-id ID] [--idle-days N] [--merged]`: reports disk usage (`bytes`, `ignoredBytes`) for owned worktrees, largest first; pre-warmed spares are reported apart under `pool`.
- `worktree-reclaim (--merged | --idle-days N) [--dry-run]`: removes clean idle/merged worktrees (never forces; skips busy/dirty/multi-repo/shared checkouts) and deletes all pre-warmed spares.
- `spotlight [--task-id ID] [--repo PATH] [--on | --off | --status]`: mirrors a local managed single-repo task's worktree files live into its main repository checkout without moving branches or `HEAD`. Requires a clean main repo (`SPOTLIGHT_DIRTY_BASE`), records a backup ref (`refs/rove/spotlight/baseline`), watches with 300ms debounce (ignoring `.git` and gitignored paths), allows one active spotlight per main repo (`SPOTLIGHT_ACTIVE` on conflict; re-enabling the same task syncs immediately), and restores losslessly on `--off`, task deletion, worktree removal, or daemon exit. Rejects remote, directory, multi-repo, and LayerFS tasks (`SPOTLIGHT_UNSUPPORTED`).
- `discover-adoptable --repo PATH`: lists untracked git worktrees (`{ worktrees, unreadable }`; excludes primary checkout).
- `adopt --repo PATH --worktree PATH [--branch B] [--command CMD] [--title T]`: imports an existing git worktree as a session.
