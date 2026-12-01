# ADR 0011b — Persisted state rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/state/` owns reads, locked writes, migrations and normalization for `state.json`, `secrets.json`, `keybindings.yaml`, field notes, saved projects and kanban board models. User-facing keys and defaults are documented in [`docs/CONFIGURATION.md`](../CONFIGURATION.md) and [`docs/design/remote-projects.md`](../design/remote-projects.md); these are the implementation rules that lived in code comments until ADR 0004 moved them here.

## Decision

### State file transactions (`store.ts`)

1. `updateStateFile` and `patchStateFile` wrap a fresh read, mutation and atomic rename (`state.json.<pid>.<nonce>.tmp`) under the task-index lockfile so concurrent UI and CLI writers never lose sibling keys. Returning `false` from `mutate` skips the write and leaves the file byte-identical.
2. `writeStateFile` emits compact JSON (pretty-printing tripled bytes on every KV flush) with mode `0o600` because `engineCommand.*` can carry `--api-key=...`, and relies on `JSON.stringify` dropping `undefined` properties to delete keys.
3. `loadStateFile` never throws; when it sees corrupt JSON or a non-object root it re-reads under the write lock before moving the file aside, because another process may already have repaired it. `readStateFileStrict` throws on invalid JSON without moving the file, so an explicit reload does not move a file the user is mid-edit on.
4. `replaceStateFile` is reserved for full resets (`KVProvider` clear); every other writer must use `patchStateFile` or `updateStateFile` or it reintroduces lost updates.
5. `getPersistedBool` requires an explicit `defaultValue` and overrides it only for a stored boolean, avoiding implicit `x === true` or `x !== false` defaults.
6. `readSavedRepos` lives in `store.ts` rather than `repos.ts` so `remote-repos.ts` does not form a value-import cycle with `repos.ts` (which causes a TDZ crash when bundled).

### Secrets (`secrets.ts`)

7. `transact` serializes writes under the task-index lockfile protocol (`pid:token`, `link(2)`-or-fail, stale takeover) rather than compare-and-swap, because every writer of `secrets.json` is Rove and mutual exclusion prevents silent key loss across concurrent sessions.
8. `stagingPath` is unique per call so two writers in one process cannot collide on the same `.tmp` file, and `writeFileSync` passes `mode: 0o600` on create rather than `chmod` after rename (which would open a world-readable window). `sweepStagingFiles` runs under the lock to delete crashed `.tmp` files holding plaintext keys without needing an age threshold, and swallows errors so hygiene never fails a user write.
9. When the last key is deleted, `transact` unlinks `secrets.json` (ignoring only `ENOENT` and rethrowing permission or read-only errors) so absence keeps meaning "no secrets stored". `readAll` returns `{}` on corrupt files so a bad file never blocks task creation.
10. `resolveSecret` treats an empty environment variable (`""`) as unset so `export FOO=` in a shell profile does not silently disable a saved key. UI callers never read raw secrets: `secretStatus` returns `{ source, hint }` (`HINT_TAIL` = 4 chars) in a single `readFileSync` so settings renders do not read the file twice.

### Layout migration (`layout-migration.ts`, `retire-layout.ts`)

11. `migrateRoveClientStateLayout` copies `CLIENT_STATE_ENTRIES` while a pre-upgrade daemon may still run, whereas `migrateRoveDaemonStateLayout` copies single-writer `DAEMON_STATE_ENTRIES` only when the new daemon starts. Existing destination files win, symlinks are not followed, and `DAEMON_MIGRATION_MARKER` (`.layout-daemon-migration-v1`) is written atomically only after every entry succeeds so any failure retries on the next launch.
12. `syncFile` opens the temp file writable (widening mode bits and restoring them after if the source had no write bit) because Windows `FlushFileBuffers` returns `EPERM` on read-only handles.
13. `PLUGIN_ENTRIES` (`plugins.json`, `plugins`, `plugins-outdated.json`) are moved rather than copied at daemon start and only while the canonical registry is absent, because plugin checkouts are hundreds of MB and one writer must own `plugins.json`. `retirePreRenameLayout` (`retire-layout.ts`) retires old sources without overwriting canonical data or relocating occupied git worktrees.

### Saved projects and eligibility (`repos.ts`, `project-eligibility.ts`, `remote-repos.ts`)

14. `addSavedRepo` (`repos.ts`) normalizes local paths with `resolveMainRepoRoot` (matching `rove api add --repo` so exact-string `task.repo` routing and worktree keys never split across symlinks, case or linked worktrees) and runs `projectRejection` BEFORE acquiring the `state.json` lock so git subprocesses never widen the transaction window. Refusals return `{ rejected }` rather than throwing because most callers are opportunistic; `skipGate` is test-only.
15. `project-eligibility.ts` stays free of `repos.ts` imports and takes `isRepo` as an argument so bulk scans avoid git spawns. `pathRejection` decides structural rejections from path shape before touching disk so a deleted fixture still reports `temporary` rather than `notGitRepo`.
16. `pathRejection` checks `roveInternalRoots` before `temporary` (so a test with `ROVE_HOME_DIR` in a tmpdir reports the specific reason), exempts `~/.rove/repos` (where cloned user repos live), matches `THROWAWAY_SEGMENTS` (`.dev-sandbox`, `.scratch`) by path segment rather than prefix, rejects `isHomeDir` (even if a dotfiles repo) and passes `ssh://` remote keys through. `ProjectIntent` (`"explicit"` vs `"derived"`) differs only on `temporary`, letting users add `/tmp` checkouts explicitly while rejecting inferred ones.
17. `resolveRepoRoot` (`repos.ts`) maps subdirectories to the git toplevel so `git ls-files --full-name` paths align, passes `ssh://` keys through, and keeps the caller's spelling when it is already the toplevel by realpath (preserving `/var/...` on macOS). `resolveMainRepoRoot` resolves linked worktrees to the primary checkout so scripted task creation does not nest under a worktree.
18. `isValidBranchName` (`repos.ts`) delegates to `git check-ref-format --branch` with `shell: false` so git itself enforces ref rules and `-rf`-style names are safe. `inspectRepo` gathers primary checkout and work-tree usability in one async git spawn so bulk `--repo` filters overlap instead of running two serial spawns per repo.
19. `getSavedRepos` hides missing directories without deleting them from disk so unmounted or renamed repos return when the path reappears; `backfillSavedReposFromProjects` uses `"explicit"` intent (rows already shown in the sidebar) and skips gate failures so leaked fixtures never become permanent.
20. `samePathResolved` (`repos.ts`) compares symlink targets via `realpathSync` (falling back to lexical comparison for `ssh://` or vanished paths) because `resolveRepoRoot` can store `/var/...` while a subdirectory lookup returns `/private/var/...`. `getRepoInitOverride` checks direct key matches before spawning git because it runs on every terminal-tab render, and `setRepoInitOverride` drops the entry when both fields are empty.
21. `removeSavedRepo` (`repos.ts`) removes an orphaned `remoteRepos` entry for `ssh://` keys but leaves any OS keychain password untouched as a separate destructive action. `addRemoteRepo` (`remote-repos.ts`) updates an existing legacy pathless `ssh://user@host[:port]` row in place rather than creating a second row that older tasks never reach, and `remote-repos.ts` imports only `store.ts` to prevent an import cycle with `repos.ts`.
22. `statePath` (`repos.ts`) resolves on every call so test `ROVE_HOME_DIR` overrides work without module reloads. `getPersistedValue` exists beside `getPersistedString` because `getPersistedString` drops non-string settings such as numeric thresholds.

### Repo init, field notes and worktree settings (`repo-init.ts`, `field-notes.ts`, `worktree-base.ts`, `worktree-clone.ts`)

23. `resolveRepoInit` (`repo-init.ts`) resolves `initScript` and `initPrompt` per field with in-repo `.rove/` files beating `state.json`. `.rove/init.sh` is selected on existence (an empty file is a deliberate "run nothing" that still beats `state.json`) and invoked as POSIX `sh <rel>` with forward slashes (Git Bash treats `\` as an escape) so it needs no `+x`; `describeRepoInitSources` applies the same rules so `rove repo show` never disagrees with runtime.
24. `missingDependenciesCoda` (`repo-init.ts`) runs only for `kind: "new-task"` prompts (never `send`, dispatch or handoff into existing sessions) and is skipped whenever `initScript` is set because the script owns install. It uses the flat `LOCKFILE_DEPENDENCY_DIRS` table and infers language from the first prompt without storing state.
25. `readFieldNotes` (`field-notes.ts`) keeps `StoredFieldNote.id` optional so older notes predating ids are not dropped during launch injection, and resolves symlinks so `/var` and `/private/var` do not split one repo in two.
26. `worktree-base.ts` re-exports `PROJECT_DIR_TOKEN`, `WORKTREE_BASE_KEY`, `hasProjectDirToken` and `normalizeWorktreeBase` from the daemon package so daemon and core share one key definition while core owns the state-store read policy. `WORKTREE_BASE_CUSTOM_KEY` is TUI-only (remembering the last typed custom path), `getWorktreeBaseOverride` falls back to `null` when a `$project_dir` override has no `projectDir`, and changes apply to the next task without a daemon restart while existing tasks keep their `worktreePath`.
27. `parseCloneDirs` (`worktree-clone.ts`) drops entries containing a path separator, `.`, `..` or a leading `-` so only bare directory names are cloned into new worktrees.

### Kanban board and chat (`issue-board.ts`, `issue-chat.ts`)

28. `issueColumnKey` (`issue-board.ts`) derives columns from issue disposition rather than task status: `done` and `parked` outrank any `taskId` link so finished or parked issues never render as active, while unlinked `doing` still enters `in_progress` for `project`-placement sessions. Passing `taskExists` treats dangling `taskId` links from older stores as unlinked (back to `backlog`); omitting it lets the link alone decide where no task index is available.
29. `BOARD_COLUMN_ORDER` places `parked` between `in_progress` and `done`, `buildIssueBoard` caps `parked` and `done` at `COLUMN_CAP` (20) with overflow in `hiddenCount`, and `compareIssues` breaks ties by `id` descending because `created` is day-granular. `moveBoardSelection` runs over the post-cap rendered board, clamping rows and re-anchoring stale selections on the first card.
30. `applyBoardAttention` (`issue-board.ts`) floats `in_progress` cards needing a person to the column head (view-only, stable order) via an injected `needsYou` predicate to keep `task-group.ts` imports out; it never floats `parked` cards because a blocked engine is often why the issue was parked.
31. `nextPlaceholderIndex` (`issue-chat.ts`) returns one past the highest existing `images[N]:`, `pdf[N]:` or `files[N]:` index across all three prefixes (not the count) so deleting a middle line never mints a colliding label. `withImagePlaceholders` writes the paths straight into the issue body so they persist and ride the first prompt.

### Preferences and runtime settings

32. `resolvePreferredVendor` (`vendor-prefs.ts`) checks `lastActiveVendor`, then `defaultVendor`, then legacy read-only `lastSelectedVendor`, then the first enabled engine, validating each layer independently and skipping disabled engines so headless paths also honor Settings. `setGlobalDefaultVendor` writes both `defaultVendor` and `lastActiveVendor` so an earlier pick does not outrank the new default; `firstEnabledVendor` falls back to `DEFAULT_TASK_VENDOR` even if disabled because a task requires an engine.
33. `readKeybindingsFile` (`keybindings-file.ts`) caches the parsed YAML per process (cleared by `resetKeybindingsFileCache` on live reload), falls back to `.yml` when `.yaml` is absent while always reporting `.yaml` as `path`, and never throws.
34. `writeLastActiveTaskId` (`last-active.ts`) is global last-writer-wins with no multi-TUI coordination and never writes `null`, so clearing focus preserves the last real focused task.
35. `SIDEBAR_COLLAPSED_KEY`, `RAIL_FOLD_STYLE_KEY` and `SIDEBAR_WIDTH_KEY` (`sidebar-collapsed.ts`) go through the shared KV context rather than separate caches so the rail and Settings stay in sync without a reload.
36. `persistedScrollbackRows` (`scrollback.ts`) is read at PTY construction only; live PTYs keep their initial scrollback buffer because xterm reflow on live resize is not worth the churn.
37. `TabStripMode` (`tab-strip.ts`) is one enum (default `"never"` because the sidebar already lists tabs) rather than two booleans, avoiding contradictory states. `resolveTabStripMode` honors legacy `TAB_STRIP_HIDE_SINGLE_KEY` on read only without writing back, avoiding KV writes from render paths.
38. `sound-volume.ts` uses linear `0..1` amplitude applied to WAV samples because `afplay`, `aplay`, `omxplayer` and Windows `Media.SoundPlayer` accept no volume flag. `SOUND_VOLUME_STEPS` includes the default so cycling returns to it, and `nextSoundVolume` picks the first step above `current + 1e-9` (wrapping when none is louder) so between-step values advance without skipping a level.
39. `shownPercent` (`usage-show.ts`) flips only the displayed percentage (`used` vs `left`, clamped at `0`); severity tones always follow the share used.
40. `auto-status.ts`, `dispatcher.ts` and `permission-bypass.ts` read fresh from `state.json` on each decision or launch so toggling them requires no daemon restart.
41. `fetchHeadlessGatewayEnv` (`provider-gateway.ts`) short-circuits before touching the daemon socket whenever `providerGateway.enabled` is false, and returns `undefined` on an older or unreachable daemon so the session environment stays untouched.
42. `tabs-persistence.ts` stores `terminalTabs.<taskId>` keys written only by the daemon; every other caller mutates tabs through `tabs.apply`.
