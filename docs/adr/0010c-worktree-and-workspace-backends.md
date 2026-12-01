# ADR 0010c — Worktree manager and workspace backends

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/orchestrator/worktree/` and `packages/rove-core/src/orchestrator/workspace/` run git worktree commands, salvage and checkpoint snapshots, path guards, slug allocation, and workspace backends (`borrowed`, `git-worktree`, `cow-clone`, `layerfs`, `remote`). These rules were comments in that code until ADR 0004 moved them here. User-facing behavior and LayerFS setup live in [`docs/WORKTREES.md`](../WORKTREES.md), [`docs/CONFIGURATION.md`](../CONFIGURATION.md), and [`docs/design/workspace-runner.md`](../design/workspace-runner.md).

## Decision

### Git execution and listing (`git.ts`, `manager.ts`, `manager-branch.ts`, `manager-list.ts`, `concurrency.ts`, `checkout-progress.ts`, `disk-usage.ts`, `teardown.ts`)

1. `git` in `worktree/git.ts` uses Node's `spawnSync` with an argument array, `shell: false`, and a required `cwd` (never `process.cwd()`). Vitest runs under Node where `Bun` is absent, array argv keeps user strings out of a shell parser, and concurrent operations target different repos.
2. `GitWorktreeManager.runGit` is async even locally because a large repo's `worktree add` can take minutes and remote calls cross SSH. Setting `opts.readOnly` merges `READ_ONLY_GIT_ENV` (`GIT_OPTIONAL_LOCKS=0`) over caller env; it is only for non-writing commands because a writer without its lock can corrupt the index.
3. `GitWorktreeManager.create` throws when the target directory exists without a git registration (stale debris may hold user files, so never delete it) and ignores `baseRef` when reusing an existing branch so it never moves that branch. `tryDescribe` returns the caller's path verbatim rather than git's `/private/...` realpath because callers compare exact strings; remote paths skip local `canonicalize`.
4. `deleteBranchIn` in `manager-branch.ts` re-probes `branchExists` after a non-zero exit instead of matching localized git stderr, treating an already-gone branch as deleted. `renameBranch` returns without error when `from` is gone and `to` exists so a retried or external rename converges on the requested state.
5. `branchHasUpstream` throws on git failure instead of returning `false`, because an unreadable probe is ambiguity and must not authorize an automatic branch rename.
6. `listBranchNames` in `manager-list.ts` reads full refnames rather than `:short`, because `:short` renders `refs/remotes/origin/HEAD` as bare `origin` and would falsely vote `"bare"` in branch-style inference.
7. `adoptablePaths` excludes git's first `worktree list` entry (the repo's primary checkout) as well as `ctx.dir` (which may itself be a linked worktree), so `adopt` can never record the primary checkout as a disposable task.
8. `unreadableWorktreeNames` compares `<git-common-dir>/worktrees/` entries against `worktree list --porcelain` by resolving each admin dir's `gitdir` pointer path (not its basename, since git deduplicates colliding names as `foo` and `foo1`). It returns names only as a diagnostic because an unreadable admin dir cannot supply a safe path to adopt.
9. Per-worktree probes (`listManaged`, `listAll`) run through `mapWithLimit` capped at `PROBE_CONCURRENCY = 6` so remote projects neither serialize many SSH round-trips nor open an unbounded channel storm. A failed dirty probe returns `null` rather than `false`, because unknown must never read as clean.
10. `checkoutProgressReader` matches the `N% (a/b)` tail on stderr rather than the `"Updating files:"` label because git translates the label, buffering unterminated chunks across writes.
11. `ignoredBytes` in `disk-usage.ts` returns `null` when `git status --ignored` prints to `stderr` even with exit code 0, because git exits 0 after warning that it skipped an unreadable directory. `checkoutExists` returns `false` only when the parent directory is accessible, and `null` otherwise.
12. `runRepoTeardown` runs after the dirty gate in `removeWorktree` so a refused removal leaves the task's services running, and never throws because a failing or hung script must not block a confirmed deletion.

### Paths and slug allocation (`paths.ts`, `slug-allocator.ts`, `animal-names.ts`)

13. `isUnderManagedWorktreesRoot` requires an exact `<repo-key>/<slug>` depth (and `projectDir` when `worktree.basePath` uses `$project_dir`). A `true` result authorizes `rm -rf` on an orphaned directory, and allowing any depth would let a `~` or `~/code` override match unrelated projects.
14. `SlugAllocator.allocate` and `claim` serialize on one promise chain and re-read occupied slugs (active tasks, disk directories under managed roots, and pending picks) inside it; callers must call `commit` after persistence or `cancel` on rollback, or the slug stays unpickable for the process lifetime. `ANIMAL_NAMES` must stay single-token and deduplicated because the allocator does not deduplicate at runtime.

### Removal, salvage and checkpoints (`manager-remove.ts`, `salvage.ts`, `salvage-ignored.ts`, `checkpoint.ts`, `branch-anchor.ts`)

15. `isRegisteredWorktree` checks registration via the owning repo's `git worktree list`, never `rev-parse --git-common-dir` from inside the worktree. Discovery walks parent directories, so a nested worktree (`<checkout>/.rove/worktrees/<slug>`) still resolves to its repo after deregistration and would throw on every retry.
16. `removeWorktree` classifies a failed `git worktree remove` by re-probing `isRegisteredWorktree` instead of trusting exit code 255, and checks `deregisteredWorktreeResidue` (dangling `.git` pointer whose `<repo>/.git` still exists on macOS; reachable repo with no registration on Linux) before the orphan `rm -rf` path so an undeletable directory inside the user's checkout is reported via `onResidue` and never deleted. After a forced orphan `rm -rf`, it checks `exec.exists` because `rm -rf` can exit 0 while leaving undeletable files behind.
17. On a missing directory, `removeWorktree` prefers the caller's `opts.repo` and `opts.branch` before running `git worktree prune` and optional branch deletion: spawning in a missing path returns exit `-1`, and walking up from `~/.rove/worktrees/<key>` finds no repo (or an unrelated one). It also runs `git worktree prune` after a normal `worktree remove` to clear rare leftover `.git/worktrees/<name>/` entries.
18. `salvageWorktree` builds snapshots with a throwaway index in the worktree's gitdir seeded from `HEAD` (`read-tree HEAD`, `add -A`, `add -f` for small ignored paths, `write-tree`, `commit-tree`) instead of `git stash create` (which ignores `-u` and drops untracked files) or an empty index (which makes `.gitignore` hide tracked files and snapshot them as deletions). `createSalvageRef` writes refs with an empty `<oldvalue>` (never an all-zero OID, which is hash-length dependent) and numbered suffixes so same-second batch deletes never overwrite each other; `branchRefSlug` preserves UTF-8 bytes so non-ASCII branch names do not collapse to `detached`.
19. `smallIgnoredPaths` returns `"unknown"` when `git status --ignored` fails: `removeWorktree` refuses on `"unknown"` (an empty list would authorize destruction), whereas `salvageWorktree` degrades to snapshotting without ignored files so salvage never aborts a confirmed removal. `duKb` passes `--` (for leading-dash filenames), chunks argv to `DU_ARGV_BUDGET_BYTES` (96 KB, under macOS and Linux `ARG_MAX`), and measures newline-containing filenames one by one; `MAX_IGNORED_ENTRY_KB` is 64 MB.
20. `snapshotTree` in `checkpoint.ts` copies the worktree's real index with `cp -p` into a throwaway index inside the gitdir (never inside the worktree, where `add -A` would capture it), preserving mtime so git's racily-clean check catches same-size edits made right after the last index write. `takeCheckpoint` uses create-only `update-ref` (`""` old value) so concurrent writers never overwrite a checkpoint.
21. `anchorBranchTip` skips writing a salvage ref when `git for-each-ref --contains <tip>` finds another ref reaching the commit (the `--no-ff` merge case) and never throws so it cannot turn a requested deletion into an error.

### Workspace backends (`clone-ignored.ts`, `cow-clone.ts`, `layerfs.ts`, `remote.ts`, `registry.ts`)

22. `clone-ignored.ts` invokes Darwin `SYS_clonefileat` (462) with `AT_FDCWD = -2` (Linux's `-100` returns `EINVAL`) through `/usr/bin/perl` (`CLONEFILEAT_PERL`) and checks APFS with `/bin/df` using absolute paths so `PATH` cannot shadow them; one `clonefileat(2)` per directory is atomic and about 10× faster than `cp -c -R`. `regenerableDirNames` includes only built-in defaults active for that worktree, never user-added `.rove/clone-dirs` entries.
23. `CowCloneBackend` probes clone support on macOS with `clonefileat(2)` rather than `cp -c` (macOS `cp -c` exits 0 and silently copies across volumes), chunks top-level `cp` calls to `CP_CHUNK = 200` to stay under `ARG_MAX`, creates the target with `worktree add --no-checkout`, and copies the parent's per-worktree index (`carryIndex`, falling back to `git reset -q`) to preserve staged state. Re-materializing without `forkFrom` cuts a plain worktree so a vanished fork never re-clones the parent's current files.
24. `LayerfsBackend` uses a timestamped branch name (`${spec.slug}-${Date.now().toString(36)}`) because LayerFS branches outlive their task with no delete call, forwards terminal size and `TERM` via bare `-e` flags, and unbinds before `workspace unmount` because unmounting under a live bind leaves the Sandbox stuck in `Retained(TeardownCustody … Join)` until container removal.
25. `RemoteBackend.dirtyPaths` returns `[]` because no task files live on the local disk and the remote machine's own dirty gate runs inside `dispose`; a forced `dispose` drops the local link even when the remote machine is unreachable. `WorkspaceRegistry.get` throws on an unregistered backend id rather than guessing.

## Consequences

- `LayerfsBackend.ensureProject` imports a repo into LayerFS once with `layerfs init`; a later task whose `baseRef` is newer than that import fails at checkout.
- `managedWorktreeRootsFor` does not remember past `worktree.basePath` overrides (also noted in `packages/rove-daemon/src/daemon/worktree-paths.ts`).
