# ADR 0010b — Orchestrator task lifecycle, editing and landing

- Status: accepted
- Date: 2026-12-01

## Context

The top-level modules of `packages/rove-core/src/orchestrator/` own task creation, edits, ordering, wire error contracts, worktree coordination, forks, deletion, and branch landing. These rules were comments in that code until ADR 0004 moved them here. User-visible worktree, fork, checkpoint, and child-task behavior is documented in [`docs/WORKTREES.md`](../WORKTREES.md) and [`docs/design/child-sessions.md`](../design/child-sessions.md).

## Decision

### Creation, focus and titles (`core.ts`, `core-create.ts`, `projects.ts`, `title.ts`)

1. `Orchestrator.subscribeTasks` delegates to `TaskIndexStore.subscribe` without calling the listener directly. Calling the listener directly double-publishes `task.snapshot` on daemon boot and throws before `load()` finishes.
2. `Orchestrator.setActiveTask` persists focus eagerly via `writeLastActiveTaskId` without bumping `updatedAt`. Bumping `updatedAt` would reorder rows under a click in the `recent` sort (ADR 0007 rule 10).
3. `createTaskRow` validates `planExtraRepos`, rejects the home directory (`isHomeDir`), and claims an explicit `worktreeName` against the normalized git root before saving a project or creating the task row. Refusing early leaves no orphan project or unmaterializable task, and normalizing subdirectories to the git toplevel prevents ghost projects with their own worktree roots.
4. `createTaskRow` leaves `branch` empty unless given, and persists `baseRef` and `worktreeName` on the row. Leaving `branch` empty lets `ensureWorktree` derive it against live branches and follow a rename made before first enter, while persisting `baseRef` and `worktreeName` survives a daemon restart before materialization.
5. `ProjectCoordinator.ensure` throws on an ineligible repo (explicit user actions where a silent no-op looks broken), while `ensureIfEligible` returns `null` (used by `createTaskRow` and `WorktreeCoordinator.adopt` so `/tmp` fixtures stay out of saved projects). `ensureIfEligible` checks already-saved repos before the eligibility gate so existing projects keep working.
6. `sanitizeTaskTitle` strips C0, DEL, and C1 control characters (including `\x1b` and `\x9b`) and collapses whitespace runs at both `createTask` and `setTitle`, because `display-width` measures code points below `0x20` as zero cells and a newline slips past truncation and breaks the sidebar row. `deriveTitleFromPrompt` slices by spread code points so it never bisects a surrogate pair.
7. `PLACEHOLDER_TASK_TITLE` (`"(new task)"`) is the single source of truth shared with `isPlaceholderDerivedBranch` and `TaskEditor.followBranchToTitle`. A drifted private copy silently breaks first-rename branch-following.

### Branch style, task edits and ordering (`branch-style.ts`, `task-editor.ts`, `move-partition.ts`, `move-project.ts`)

8. In `inferBranchStyle`, non-conventional prefixes (`user/…`, `backup/…`) do not vote, ties break toward `"typed"` (because the default branch always votes bare, so `main` plus `feat/x` reads as typed), and prefix frequency ties break alphabetically for determinism.
9. `identitySlug` falls back to a 6-character suffix of `taskId` when a title kebab-cases to nothing (CJK, Cyrillic, emoji, punctuation), so non-Latin titles do not all collide as `task-2`, `task-3`. `uniqueBranchName` tries `-2` through `-99` before falling back to that suffix so allocation never fails.
10. `TaskEditor.setVendor` and `setCommand` treat `effort` and `model` as tri-state (`undefined` keeps, `""` clears to engine default, non-empty sets), and clear unpassed pins on a vendor switch so another engine's model is never passed to the new engine. Same-vendor calls still run when only `effort` or `model` changed.
11. `TaskEditor.observeLanguage` ignores `null` from `detectLanguage` and writes only on change, so a short reply like `"ok"` cannot erase a language established by a full prompt.
12. `TaskEditor.setWorkerReport` is separate from `setStatus` because `setStatus`'s unchanged-status early return would drop a re-report on an already-`done` task. Fields merge onto the previous report and `at` always restamps.
13. `TaskEditor.setPRStatus` compares `lastError` separately from `samePrStatus`: `samePrStatus` omits `lastError` so a healthy PR does not rewrite the store every tick, yet the chip renders `lastError` and needs to set and clear it.
14. `TaskEditor.setTitle` records `engineTitle` when `fromEngine` is set so a restart does not re-apply an old engine title over a later rename; `followBranchToTitle` excludes the task's current branch from the taken set so it cannot force its own successor to `-2`.
15. `TaskEditor.moveTask` reorders within `movePartition` (same repo, pinned flag, and archived state) with edge-stop, because stepping past hidden rows would move nothing on screen. `moveProject` and `holdProjectPlace` order each project by its first task in the store: `moveBlock` moves a project's rows as one block, and `holdProjectPlace` closes up the remaining tasks before archiving or deleting its lead row so the project keeps its place.
16. `moveTaskToProjectRow` runs all refusals before `ensureProject` so a rejected move saves nothing, refuses `~` rather than silently redirecting to Ungrouped, and clears `gitRepo` when a moved worktree returns to its origin repo.

### Wire errors and dirty output (`errors.ts`, `dirty-paths.ts`)

17. Errors that remote callers or the CLI branch on (`DIRTY_WORKTREE_CODE`, `TASK_DELETING_CODE`, `MAIN_CHECKOUT_DIRTY_CODE`, `EMPTY_BRANCH_CODE`, `MISSING_REF_CODE`, `LAND_CONFLICT_CODE`, `GIT_COMMAND_FAILED_CODE`, `TOO_MANY_REPOS_CODE`, `ReparentRefusal`, `MoveRefusal`) put their code in `message`, because the daemon RPC wire rebuilds errors as `new Error(message)` and drops `error.name`. `ReparentRefusedError` never uses the words `"task not found"`, which the wire mapper types as `TASK_NOT_FOUND`.
18. `isDirtyOutput` in `dirty-paths.ts` is defined as `parseDirtyPaths(stdout).length > 0`, so the dirty gate and its file list never disagree on whitespace-only output such as `"\n"` from a remote `ExecHost`.

### Worktree coordination, forks and deletion (`worktree-coordinator.ts`, `fork-task.ts`, `spawn-child.ts`, `task-deletion.ts`, `multi-repo.ts`)

19. `WorktreeCoordinator.worktreeLocks` shares the in-flight path promise (plus a `forked` flag) so concurrent callers read the created path directly instead of re-fetching the store (which throws `TaskNotFoundError` if a delete landed meanwhile), and a plain enter cannot hand an uncloned worktree to a concurrent fork.
20. `WorktreeCoordinator.reservedBranches` holds auto-derived branch names in flight until `worktree add` finishes, so same-titled siblings in a parallel round do not derive the same branch before git's ref list sees the first one.
21. `WorktreeCoordinator.createWorktree` commits slugs to `SlugAllocator` only after `store.update` persists `worktreePath` (and `extraRepos`). Any failure rolls back every freshly created checkout and any branch that did not exist before the call, preventing invisible debris and stranded slugs.
22. `WorktreeCoordinator.adopt` serializes per canonical path in `adoptLocks`, uses `listAdoptablePaths` instead of `listAll` (avoiding per-worktree status and log spawns), and returns the workspace owner when `ifExists: "return"` hits a shared directory.
23. `Orchestrator.clearWorktreePath` is a no-op when `!workspaceCapabilities(task).ownsDirectory` (blanking a `dir` task's path would make `ensureWorktree` return `""` for good) and clears every row sharing that canonical path.
24. `forkTaskRow` materializes a lazy parent first so the clone captures its real tree, cuts from the parent's `HEAD` regardless of caller `baseRef`, copies `repo` and `gitRepo` for a moved parent, and materializes eagerly so the copy reflects the parent as it is now rather than at first enter.
25. `TaskDeletionCoordinator.prepare` takes sorted `pathLocks` across every directory in the deletion set before running the dirty gate or marking rows, preventing deadlocks and stopping two concurrent deletes on one directory from each seeing the other as a survivor and skipping the gate.
26. `TaskDeletionCoordinator.finish` keeps `force` frozen from `prepare` (a daemon restart replay salvages instead of re-gating a confirmed delete), clears each removed extra repo on the row so retries skip it, and runs `dropCheckpoints` best-effort because checkpoint refs live in the common gitdir. `probeDirty` skips `ignoredWork` when `dirtyPaths` fails on a vanished path so a hand-removed worktree is not blocked by `"unknown"`.

### Landing (`land.ts`, `land-preflight.ts`, `land-multi.ts`)

27. `landPreflight` reads the base branch with `git symbolic-ref --short HEAD` rather than `rev-parse --abbrev-ref HEAD`, because on an unborn branch `rev-parse` exits 128 and prints `HEAD`, misreading an unborn `main` as detached. A `rev-parse --verify --quiet HEAD` probe on failure separates a real detach from an unreadable repo or unborn base.
28. `landTask` separates commit-time git failures (hooks, signing keys, unset `user.email`) from merge conflicts by checking `conflictedFiles` and `git diff --cached --quiet`, throwing `GitCommandFailedError` without resetting a staged squash merge so the user can commit it by hand. After `--no-ff`, an unchanged `HEAD` ("Already up to date") is rejected rather than reported as success.
29. `Orchestrator.landTask` refuses with `TaskDeletingError` while `task.deletion` is set so landing never races deletion. `removeLandedWorktree` kills the engine via `tearDownSession` after the safety refusals and before `git worktree remove` (writing into an unlinked cwd loses data silently, while a refused land must not kill a live session); in `landTaskAll`, `tearDownSession` runs only for the primary repo.
30. `contentLanded` in `land-multi.ts` uses `git merge-tree --write-tree` to detect an already-squashed repo on a resumed multi-repo land (a squash writes a new commit and leaves commits ahead > 0), falling back to `false` on conflict or older git so the merge decides.

### Sessions without a folder (`session-folder.ts`, `core-create.ts`)

31. `task.openDir` reads `noProject` with `dir` equal to the home directory as "no folder was chosen" and sets `ownFolder`, so every client, older ones included, gets the same behavior without a new field. `shell: true` (New shell) keeps the home directory, as any terminal does. Somebody who picks the home directory sends no `noProject`, and a routine calls `openDirectoryTask` directly, so both keep the directory they name.
32. An `ownFolder` row keeps `repo` at the home directory and only `worktreePath` at `~/.rove/sessions/<date>-<random>`. `movePartition` and the web client order Ungrouped rows by equal `repo`, and the labels built from `repo` stay as they were. Without a title it is stored as `PLACEHOLDER_TASK_TITLE`, because an empty one goes out as the path (`displayTaskTitle`), and the auto-title pass names it from the conversation in its folder.
33. `isRoveFolder` lets Claude skip its trust question in exactly one directory: a direct child of `~/.rove/sessions` or `~/.rove/routines`, or a bot's work folder. The path is resolved first, and trust is written with `--exact`, so a symlink, a parent or a folder inside never gets it.
34. Deleting the last session in such a folder calls `rmdir`, which fails on a folder with anything in it. There is no repository to salvage into, so files are left in place instead of being refused or forced. `BorrowedBackend.materialize` makes the folder again when somebody removed it by hand.
