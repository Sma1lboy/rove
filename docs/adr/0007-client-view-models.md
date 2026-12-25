# ADR 0007 — Sidebar, worktree and settings view models

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-client/src/{sidebar,worktree,settings,lib}` are pure view models the TUI and the web both read. These rules were comments in that code until ADR 0004 moved them here.

## Decision

### Worktree reads

1. "Could not read" is `null`, never zero counts. A missing repo, EACCES, git off PATH and a vanished worktree all return `null`; `+0 −0` means a clean worktree. Merging the two makes an unreadable worktree look safe to land or delete. `worktree.changes` carries the same split: a path in `unreadable` maps to `null`, a path also in `noRepo` (the folder exists and neither it nor a parent has a `.git`) maps to `"no-repo"`, which hides Diff, an absent path means "not collected" and draws no chip.
2. `readWorktreeChanges` is synchronous and for one-shot CLI use only. `git status` costs time in proportion to the repo; on a render path it froze the Tasks pane on a 30 GB repo. Render paths use the async poller and share only `parsePorcelain`.
3. Every `git status` runs with `GIT_OPTIONAL_LOCKS=0`. Otherwise it may take `.git/index.lock` and race the engine's commits.
4. In porcelain output a `D` in either column is a deletion and everything else an addition; a rename is one addition.
5. `readPreviewFile` checks the real path (symlinks resolved) stays inside the worktree's real path and takes the type from the real path's extension, so a symlink can neither leave the worktree nor rename a type. It reads one byte more than the stat size: a file that grew since is refused, never truncated.
6. Review reads (`worktreeFiles`, `worktreeDiff`, `worktreeDiffFile`) have one implementation that runs in the daemon owning the worktree. That is how a hub reads a task on another machine.

### Sidebar rows

7. A project's key is the machine id plus the path identity. The path alone would merge `~/i/rove` on two machines. The local machine uses the bare path, so single-machine keys did not change.
8. Checkouts whose tasks name the same `repoId` share one project, keyed by its home checkout: this machine's if the repo is checked out here, else the first other machine's. Keying by the home checkout rather than the id keeps fold state and move mode stable on one machine, and makes a header action land on the home checkout.
9. A header label is the narrowest that is unique on screen: the basename; then the last two path segments when the clash is on one machine; then `host:basename` when it is only across machines. The second step comes first, or two checkouts on one remote machine both read `host:rove`. A merged project's label never includes the host.
10. The `recent` sort uses `createdAt`. `updatedAt` also moves on bookkeeping (a first open, a PR poll) and would reorder rows under a click.
11. `reconcileSidebarRows` returns the previous row object when a task's rendered fields and index are unchanged, and the previous array when every row is. Each `task.snapshot` deserializes new Task objects and lists key by identity, so without this every push rebuilt every row; OpenTUI 0.2.4 keeps about 300 bytes of native memory per create/destroy.
12. `sameSidebarRowTask` compares exactly the fields a row renders. A newly rendered field must be added there or it draws stale. `updatedAt` and `prStatus` are left out on purpose.
13. A row is named by its task title, else its branch. A `dir` row with an auto-made title (`<dir>-xxxx` or the repo's name) reads its live HEAD, else its directory truncated from the start so the leaf stays visible, else "scratch".
14. The PR chip answers "can this land": conflict, then failing checks, then passing. Pending checks, review state and merged or closed draw nothing. A provider that cannot be reached keeps the last value with its colour removed.

### Settings

15. Each section is an ordered list of rows; a row's index is its position, and activation looks up `row.kind`. Adding or moving a row is one line.
16. A row that depends on a mode is listed always (`editor-custom`). A row that appears and disappears moves every row under it and the cursor with them. For the same reason the Dev section appends new experimental switches at the end.
17. Hook install and uninstall are each one row for all engines. Per-engine checkboxes would be a second switch next to the one each engine card already has.
18. `displayEndpoint` shows the live URL in `custom`, the refused address in `refused`, and the remembered one otherwise. It never falls back to the raw mode value, which would print `Endpoint  jev`.
19. `generalLabelLayout`: a General row sits right of the 14-cell section list and is cut without an ellipsis. Enough room gives a 30-cell label column and the hint; less gives the hint 18 cells and the label the rest; less than that drops the hint and stops padding. A flat 30-cell pad cut the label itself at 46 columns.
20. Settings search matches a long description by substring only. Fuzzy matching over prose finds `sound` in "Transparent background".

### Mod settings

21. A `secret` value never reaches the renderer; a fixed run of dots hides its length. An unset secret shows as unset, since dots would claim a key exists.
22. Turning a boolean off removes the key, unless the manifest default is truthy; then it writes `0`, or the setting reads back as on.
23. Number input that is not a number is refused, not written.
24. `parseLastRun` takes the newest record that parses, from the last 64 KB of the log. A half-written last line must not blank the row.
25. An unparsable manifest leaves `platformOk` true: there is no evidence the platform is unsupported, and the row already says the manifest is unreadable.
26. Event kinds and vendor ids in the events feed are shown raw. They are the engine's identifiers, not UI copy, and do not go through i18n.
