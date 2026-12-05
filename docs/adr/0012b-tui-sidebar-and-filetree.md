# ADR 0012b — Sidebar and file-tree pane rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove/src/tui/panes/{sidebar,filetree}/` hold the framework-free view models, navigation controllers, menus and async pollers for the sidebar and Files pane. These rules were comments in that code until ADR 0004 moved them here.

## Decision

### Sidebar grouping and tree shaping (`project-groups.ts`, `tree-core.ts`, `tree-ids.ts`, `tree-search.ts`, `machine-layer.ts`, `nav-core.ts`)

1. `buildSidebarGroups` (`project-groups.ts`) is the single source of project membership and order shared by the expanded tree and the folded rail, so a project hidden in one is absent from the other. Tasks with queued or running `deletion.phase`, `archived === true`, or routine runs are excluded at entry, while failed deletions (`error`) stay visible so the row returns with its error caption.
2. `isClosedDownProject` hides a project only when its sole row is a directory session whose `tabsByTask` entry is present and empty. An absent entry means "never mounted since restart", not zero tabs, or the sidebar would boot empty; any worktree task under the project keeps it visible.
3. No-project tasks collect into one scratch section above all projects (`SCRATCH_SECTION_ID`) rather than minting a header from a temporary directory, and chat-connector projects sink below regular projects under every sort.
4. `buildRowsFromGroups` (`tree-core.ts`) flattens projects, tasks and child tasks into one row list with `depth` capped at `MAX_TREE_DEPTH` (3, deeper rows carry `level`), so one cursor over `treeFlatIds` walks every generation; project headers stay out of `treeFlatIds` so per-task keys need no header guard. A parent with more than `AUTO_FOLD_CHILDREN` (5) children folds by default unless the user opened it (`openedTasks`) or `selectedTaskId` sits under it.
5. Sentinels in `tree-ids.ts` (`RECENT_ROW_ID`, `SCRATCH_SECTION_ID`) avoid ULID shape and omit `TAB_ROW_SEPARATOR` (`"::"`), so `parseRowId` yields an id that misses every task lookup instead of acting on a real task. `TAB_ROW_SEPARATOR` matches the PTY registry's key format so one parser covers both.
6. `filterTreeRows` (`tree-search.ts`) matches each field in `rowHaystacks` separately instead of concatenating them, because `fuzzyMatch` is a subsequence check and joining strings lets a branch query match across a branch and title. Matches keep their ancestors and a project header hit keeps its whole subtree.
7. `applyMachineLayer` (`machine-layer.ts`) returns the input array by reference when no remote machines are registered, keeps offline machines' rows greyed rather than dropping them so work records do not vanish, and drops rows of unregistered machines along with any project header left empty so it never reads as an empty local project. Local tasks with a remote workspace keep their row.
8. `focusPaneForNav` (`nav-core.ts`) moves focus to `"workspace"` when entering a rail page and back to `"sidebar"` on `"terminal"`. Rail pages gate bare keys on focus, so without it `n` on Automations would hit the sidebar's new-task binding. `PAGE_ACTIONS` is a closed list so plugin pages cannot claim arbitrary chords.

### Sidebar row view, menus and pollers (`row-view.ts`, `task-group-view.ts`, `view-core.ts`, `labels.ts`, `tree-menu.ts`, `git-head.ts`, `worktree-changes-poller.ts`, `controller.ts`)

9. `rowIsLoading` (`row-view.ts`) is the single source for whether a row spins, called by `buildSidebarRowView` and spin checks alike so spinners cannot freeze on a drift. `withSpinnerFrame` reads the frame accessor only when `loading` is true so idle rows never re-derive on the spinner tick.
10. `buildSidebarRowView` prints the `◇N` subagent prefix only while spinning so a missed end event cannot stick on a quiet row, and omits compaction state because Esc during `/compact` cancels its end event. Status glyphs use `!` and `○` (1 cell in every monospace font) rather than `◌` or `✕`.
11. `taskGroupIn` (`task-group-view.ts`) passes `tabAlive: null` because a pane lacks the PTY host's session inventory (only CLI `context` has `pty.list`). `compareTaskGroup` captures `now` once per sort so a debounce boundary crossed mid-sort never makes the comparator inconsistent.
12. `resolveSidebarWidth` (`view-core.ts`) clamps a user width pin on every read against `MIN_WORKSPACE_WIDTH` (40) instead of at write time, so a pin survives a narrow terminal and returns when widened. `spacedTitle` (`labels.ts`) puts the spacer inside the text because Yoga can compress flex `gap` in narrow panes, and `truncateTitle` uses `approxCharCells` to match `approxCellWidth` on CJK text.
13. `rowTokenTone` maps plugin semantic tones (`info` → `primary`, etc.) rather than accepting raw colours so plugins cannot clash with the user's theme.
14. `tree-menu.ts` omits any verb that cannot act on the row: copy, branch-rename, sync and land gate on recorded `branch` / `worktreePath` or `ownsBranch`, `runAgain` gates on a delivered `task.prompt`, `moveToProject` gates on `canMoveToProject`, and entries carry `bindingId` so unbound chords disappear via `legendCap`.
15. `resolveBranchHead` (`git-head.ts`) fingerprints `.git/HEAD` mtime+size before spawning `git symbolic-ref` (not `rev-parse --abbrev-ref`, which prints `HEAD` on detached HEAD) and caches only genuine resolves. Caching a timeout against a valid fingerprint would blank the branch label forever. Linked worktrees follow their `.git` file to the worktree's own `HEAD`, and a folder with no `.git` caches its answer for `NO_GIT_RECHECK_MS` (60 s): each of these used to spawn `git` on every 2 s clock tick, which on a 412-session state came to about 16 git processes a second from the sidebar alone.
16. `worktree-changes-poller.ts` is the no-daemon fallback for `+N −M` chips, using `GIT_OPTIONAL_LOCKS=0`, `POLL_TIMEOUT_MS` (4 s), `SLOW_REPO_RETRY_MS` (60 s) and `MIN_POLL_INTERVAL_MS` (1.5 s); when the daemon advertises `worktree.changes`, the sidebar spawns zero git processes.
17. `createSidebarController` (`controller.ts`) treats cursor `-1` (no selection yet) like `0` and disarms a pending `g g` chord (`GG_CHORD_TIMEOUT_MS` = 700 ms) on any other navigation.

### File-tree pane (`rows.ts`, `pane-core.ts`, `keys-core.ts`, `search.ts`, `status-tree.ts`, `tree.ts`, `file-list-cache.ts`)

18. `reconcileRows` (`filetree/rows.ts`) reuses unchanged `Row` objects and returns the previous array when nothing moved, for the same reason as ADR 0007 rule 11: every `fs.watch` refresh rebuilds rows and OpenTUI 0.2.4 retains ~300 bytes of native memory per renderable create/destroy. `sameFileList` and `sameStatusEntries` (including one level of untracked-dir `children`) suppress mtime-only no-op rebuilds.
19. `truncatePathTail` (`filetree/rows.ts`) measures in terminal cells via `truncateStartCells`, because CJK paths spend 2 cells per glyph and counting code points overdraws the status and stat columns. `statCell` (`pane-core.ts`) uses `U+2212` minus to match the sidebar.
20. `expandOrDescendAction` (`pane-core.ts`) is strictly structural (`l` never opens a file) so browsing does not pull files into preview; `enter` opens. `gitErrorIsRetryable` offers `r` only when retrying can change the answer, not for missing repos or missing `git`.
21. `watchWorktree` (`pane-core.ts`) drops `.git` and `node_modules` churn via `watchEventRelevant` and swallows watch errors so manual `r` stays the fallback. It accepts macOS FSEvents' async arming window rather than stat-polling whole worktrees.
22. `grepFileText` (`search.ts`) runs `git grep -l -I -i -F --untracked --full-name` with `TEXT_SEARCH_TIMEOUT_MS` (5 s) and `TEXT_SEARCH_LIMIT` (500), treating exit code 1 as empty results rather than an error. `matchFileNames` ranks basename hits above directory-only hits, and `searchRows` puts name matches ahead of text-only matches.
23. `statusTreeRows` (`status-tree.ts`) defaults directories to open (tracking `folded` rather than `expanded`) and merges single-child directory chains onto one row so deep trees stay short.
24. `file-list-cache.ts` keeps a bounded LRU of the last `listFiles` output per worktree so task switches paint immediately before the async refetch lands, without retaining unbounded multi-MB listings.

## Consequences

`watchWorktree` leaves a brief startup window on macOS where a write right after mounting may be missed until the next event or manual `r`. `hover-layout.ts` owns only pointer-pinned box placement reused by `ContextMenu`; no sidebar hover tooltip exists.
