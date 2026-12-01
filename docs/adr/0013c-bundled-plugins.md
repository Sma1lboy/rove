# ADR 0013c — Bundled first-party plugins

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove/src/bundled-plugins/` ships the first-party Issues and Kanban mods behind the same `PageHost` boundary used by installed plugins (`docs/design/plugins.md`, `docs/design/work-items.md`). These rules were comments in that code until ADR 0004 moved them here; Kanban chord placement notes live in [`docs/design/keybinding-decisions.md`](../design/keybinding-decisions.md).

## Decision

### Plugin boundary (`types.ts`, `issues/host.ts`, `kanban/host.ts`)

1. `hostFn` resolves its `PageHost` member at call time rather than module load, so top-level module bindings can reference host helpers before the page factory calls `bindHost`.
2. `BundledPage.title` is a `(host: PageHost) => string` function evaluated at render rather than a static string, so the rail label tracks the active UI language.

### Issues page (`issues/work-items-page.tsx`)

3. Action failures toast through `useNotifications` rather than using the muted inline notice, and the inline notice clears only on a repo switch or filter toggle so a `workItems.startedNoEngine` warning stays visible until the user changes context.
4. Each issue row leads with `#number` ahead of the title so the issue number survives truncation on narrow terminals.

### Kanban board and cards (`kanban/kanban-board.tsx`, `kanban/kanban-card.tsx`, `kanban/kanban-page.tsx`, `kanban/use-kanban-boards.ts`)

5. `needsSingleLane` checks the board's own measured width against `MIN_BOARD_CELLS` (87 = 4 × (12 card cells + 9 lane chrome cells) + 3 gaps) rather than whole-terminal width, because the sidebar eats width first (at 100 terminal columns, four lanes left 9 card cells, while `YYYY-MM-DD` plus the activity badge needs 12).
6. `KanbanPage` measures `pageRef` (mounted in both four-lane and single-lane modes) instead of the four-lane container, because measuring a box that unmounts in single-lane mode would oscillate between layouts.
7. Each lane `<scrollbox>` keeps `paddingRight={1}` so the scrollbar thumb does not paint over cards' right borders, and disables horizontal scrolling.
8. Card border precedence is selection, then attention (`waiting-on-you`), then column. The badge reads the linked task's derived group (`taskGroupOf`) rather than raw engine state so a quiet worker with a filed report or approved PR still shows attention; `idle` and `unknown` draw nothing, and Parked shows the badge passively without floating or counting toward "N need you".
9. In transparent mode `KanbanCard` drops its card background while keeping borders so cards do not stand out as opaque blocks. Cards omit vertical padding (which cost two rows per card), use `marginBottom={1}` for spacing because `<scrollbox>` has no `gap`, put `paddingLeft={1}` on `#id` so a wrapped title never glues onto the number, and fix the description preview to `height={2}` for uniform height.
10. Right-clicking a card opens the context menu and stops without falling through to select or open, matching sidebar rows.
11. `KanbanPage` treats a linked task whose id is missing from `knownTasks` as Backlog only when `knownTasks` is non-empty; an empty task index means "not loaded yet" and trusts the link so In-progress cards do not flash into Backlog for a frame.
12. `useKanbanBoards` builds the project list from the union of daemon `issue.repos`, saved projects, and live task repos so empty boards remain selectable and deleting a task never drops its board. `ssh://` remote repo keys are skipped because the issue store is keyed by local git path and would reject them as read errors.
13. `useKanbanBoards` keys the active project by `repoRoot` and the selected card by issue `id` rather than indices so 5-second polls keep selection across reorders. `KanbanBoardEntry.readError` distinguishes a failed read from an empty board (`exists: false`); a read error replaces the four columns rather than the project selector, and `readErrorKey` deduplicates toasts so polling does not repeat the same error.
14. `openDetail` patches only fields that changed against the open-time snapshot (sending status changes through `setStatus`) so untouched fields never revert an agent's concurrent edit. `openIntake` matches the created story by daemon-allocated id and falls back to the newest record if another writer raced `nextId`.
15. The header legend sets `flexShrink={1}` so narrow terminals clip the legend rather than overlapping the title.

### Story drawer, events feed, and card menu (`kanban/issue-detail-contract.ts`, `kanban/issue-detail-dialog.tsx`, `kanban/issue-detail-parts.tsx`, `kanban/use-kanban-card-menu.ts`)

16. `issue-detail-contract.ts` stays separate from `issue-detail-dialog.tsx` so the page and tests depend on the drawer's inputs and outcomes without pulling in the view.
17. The title uses a controlled `<input>` while the description uses an uncontrolled `<textarea>` (`bodyEl`) so pasted newlines survive; pasted image/PDF paths and `ctrl+v` screenshots append `images[N]: /path` lines directly to the description so they persist in the issue body and ride the first prompt with no separate attachment rail.
18. In detail mode `esc` registers as a modal member that outranks the dialog barrier so dirty edits save on close while `ctrl+c` falls through to discard; in create mode `esc` cancels so empty stories are never saved, `ctrl+s` saves without starting, and `enter`/`ctrl+enter` creates and starts.
19. Arrow keys are unregistered while a text field has focus so they steer the text cursor, and the `status` field binds no `return` so pressing enter on a done or parked story cannot start a session. `jump` defaults to `false` (stay on the board), and initial focus adapts to story state: create → title, startable → workspace, linked → open, done/unlinked → title.
20. The header status color reads the live draft rather than the open-time snapshot so `←`/`→` changes confirm visually at once. `unlink` clears `taskId` without touching the task, branch, or worktree and is the only way back to Backlog when a linked task is gone.
21. `IssueEventsSection` in `issue-detail-parts.tsx` fetches one snapshot on mount with no polling or subscription, and treats a fresh daemon or unknown task id as "no events" rather than an error because the daemon's event ring is in-memory and capped at 100.
22. `useKanbanCardMenu` omits the card's current status so a click is never a no-op write and its absence marks the active column. `pick` closes the menu before dispatching the mutation because the mutation reloads the board underneath, and `useGlobalMouseDown` dismisses on outside clicks while `ContextMenu` stops down-phase events inside so mouse-up still fires `pick`.
