# `packages/rove-web/src/` — Web UI reuse rules & chat building blocks

Style with Tailwind token classes in TSX and shared primitives/recipes in `src/ui/` (single stylesheet: `packages/rove-web/src/tailwind.css`). `scripts/web-ui-gate.mjs` enforces the mechanical rules on every PR.

## File placement

- Place new files and modules split out of near-cap files into their feature or layer subdirectory (`terminal/`, `rail/`, `transcript/`, `settings/`, `bots/`, `ui/`, etc.)—never flat at `src/` root (`packages/rove/test/architecture/dir-density.test.ts`). Keeping `src/` organized by domain lets future sessions locate features immediately by directory tree and search.

## Where a component lives

A generic piece is in `packages/rove-ui/src/` and is imported from there (`@sma1lboy/rove-ui/button.tsx`). `src/ui/` holds what needs rove-web itself: our copy, stores, layout, or one page's classes. `src/ui/` never re-exports Rove UI (`test/ui-homes.test.ts`), so a name has one file.

| Folder in `src/ui/` | What is in it |
| --- | --- |
| `controls/` | Rove UI pieces with our labels filled in (`dialogs.tsx`, `settings-rows.tsx`, `stale.tsx`, `toaster.tsx`), text and form classes |
| `chat/` | transcript rows and spacing, composers, attachments, bot chat |
| `rail/` | session rows and the sidebar |
| `shell/` | app frame, session blocks, the phone's side panel, page and search layout |
| `status/` | status dots, orb and status colours (`tone.ts`) |
| `phone/` | phone bar, tab bar, phone rows |
| `review/` | diff rows, checks, comparing attempts, link badges |
| `brand/` | engine and browser logos, the Rove mark |
| `pages/` | classes for one page only: settings, inbox, kanban, routines, usage, mods, machines, updates |

## Session blocks

On a computer `src/blocks/` lays a session out as blocks, each with its own tabs (chat, terminals, web pages, Files, Diff, Context); a phone keeps `PhonePanel` and the view switcher. Two stores hold it. `rove.web.panels` (`panels/panel-state.ts`) says which views and pages are open, and is all a phone reads. `rove.web.blocks` (`blocks/block-state.ts`) says in which block each tab sits.

- Open or close a view or a page through `panel-state` (`showPanel`, `closeBrowserTab`, `applyPanelPush`…), never by editing the tree. `reconcile` (`block-model.ts`) places what is new: session tabs in the block with the chat, views on the right in a block each, web pages on the right in one block.
- A view is opened and closed from its icon at the right of the block with the chat (`block-launcher.tsx`); **+** only adds a tab (web page, terminal, conversation) to its own block. A new view gets an icon there, never an entry under **+**. Icons that do not fit fold into **⋯** in the order of `FOLDS_FIRST`.
- A view or page behind another tab is `display: none`; a conversation or terminal behind another tab keeps its size and is only invisible (`blockBodyClass`). A narrow window draws several stored blocks as one (`fit`): act on the tab a box shows, not on the stored block with that box's id.
- What an agent opens never takes the keyboard: bring a tab forward with `revealTab`, and leave `activate(…, true)` to a press by the person.
- In Rove Desktop a web page is a native view drawn over the window: it hides while a tab is dragged (`blockBusy`) and under a menu, and follows its block through a divider drag. `e2e:desktop-blocks` checks this in real Electron (`desktop.yml`).
- Every line you can drag (sidebar, dividers, a pinned space) is `ResizeGrip` (`@sma1lboy/rove-ui/resize-grip.tsx`): it takes the pointer on both sides of the line, across the whole gap and 3px of what follows, and only the border of what comes before, so a scrollbar stays free. The line it draws (middle of the gap, 12px short at both ends, colours, timing) is set there once for all of them; a caller gives only the gap (`gapGrip`, `gapAfter`, `--grip-gap`) and what stands `beside` it. The sidebar's sits beside `nav`, not in it, because `nav` clips. `e2e:grips` checks the reach.
- A tab id is `chat:<tabId>`, `term:<tabId>`, `page:<browserTabId>` or a view kind. A body keeps `data-kind` (`browser`, `files`, `diff`, `quota`, `bot`, `chat`, `terminal`), which is what walks and theme packages select.
- `BlockWorkspace` (`block-view.tsx`) reads the stores and places tabs; `BlockFrame` under it draws, and is memoized so a store that fires without changing the tabs or the tree draws nothing. A new subscription goes in `BlockWorkspace`, and what it passes down keeps its identity while unchanged. `bun run perf:web:scale` counts what one session switch and one divider move draw.
- Classes are in `ui/shell/blocks.ts`. `bun run --filter rove-harness e2e:blocks` walks dragging, splitting, resizing, a reload, narrow windows, the old side panel carried over and where Rove Desktop's native page sits; `pre-pr` runs it when `src/blocks/` or the panel stores change.

## Reuse before adding

- Before adding any row, control, badge, disclosure, or icon, search `packages/rove-web/src/ui/` and sibling views first and reuse what already exists (add a variant there if none fits).
- Second use of the same visual pattern → extract it into `packages/rove-web/src/ui/` instead of copying class lists or eyeballing sizes/spacing.
- A settings page is built from `Group`, `Row`, `Toggle`, `Choice`, `TextRow`, `IntRow` (`packages/rove-web/src/ui/controls/settings-rows.tsx`); a dialog from `DialogShell`, `TextDialog`, `ConfirmDialog`, `ChoiceDialog` (`packages/rove-web/src/ui/controls/dialogs.tsx`). A dialog's buttons (`ACTIONS` as the last child of `DIALOG_BODY`) stay at the bottom while the body scrolls and do not move at its end; `bun run --filter rove-harness e2e:overlays` fails when they do, and `pre-pr` runs it when the dialog recipes change. `DialogShell` asks before a dismissal drops changed text; pass `keeps` when closing loses nothing (a search box, a form that saves on close). A form closes only after its save succeeds (`useSubmit`). A confirm under a setting is `ConfirmInline`, the top of a connector card is `CardHead`, an error under a form is `ErrorLine`.
- A boxed button is `<Button tone size>`: `tone` is `neutral` (default), `primary`, `ink`, `raised`, `danger` or `dangerQuiet`; `size` is `sm` (24px), `md` (28px, default, the height of an icon button), `lg` (32px, 44px on touch: the height of `Select` and `ToolbarSearch`, for a button in a bar next to them) or `xl` (40px, a page's main action). `variant` is only for the kinds that are not a box (`link`, `icon`, `row`, `pill`…). Do not put `buttonClass()` on a raw `<button>`; it is for an `<a>` that has to look like a button. Its source is `packages/rove-ui/src/button.tsx` (Rove UI, the part of this library other projects install).
- Which kind of button goes where (solid, boxed, icon, text, whole row, behind "⋯") is in `docs/design/web-buttons.md`; `web-ui-gate` fails a change that adds an unnamed icon button, a red button outside a dialog, a second solid primary, or a boxed button in a panel or list row.
- Choosing an engine, model or effort is always `EngineMenu` (`packages/rove-web/src/engine-pick/engine-menu.tsx`). Its layout and how its values are written (`default` is lowercase, engine values stay as the engine spells them) are in `docs/design/engine-menu.md`.
- A context or dropdown menu is opened from an event with `openMenu(e, items)` (`ui.ts`): at the pointer on a right-click, under the button on a press. Elsewhere it is `menu.set({ x, y, items, target })`; `Overlays` draws it with `Menu` from `packages/rove-ui/src/menu.tsx`, which takes the open state as a prop and reads no store, or with `MenuSheet` on a phone. `Chevron` and `Mark` live in `packages/rove-ui/src` too.
- A form with a text field keeps its text with `useFormDraft` (`terminal/composer/form-draft.ts`) and closes its **Cancel** through `cancelForm`; do not hold the text in `useState` or ask before closing.
- In the PR body (`## Evidence`), name the `src/ui/` primitive(s) you reused or extracted.
- `gallery.html` (`packages/rove-web/src/gallery/`, any rove-web dev server) lists every component in the source by kind and shows the pieces live, with made-up data and no bridge (sections that read the bridge run on the demo transport, so an op they need goes into `src/demo/web-fixture.json`). Look there before building; a piece you add to `src/ui` gets a tile in the same PR.
- `everything.html` (same folder, `everything.tsx`) is the whole set on one page that scrolls down: `stress.tsx`'s boxes for stacking toasts, dialogs, menus and sheets, then one box per Rove UI item (its registry description, the example from `packages/rove-ui-docs/components/demos`, buttons for its other examples), then the gallery's own tiles for what rove-web keeps. A new library example shows up there by itself. A base example (`demos/<name>.tsx`) shows the piece where it is used, not alone.

## Colours

Components (`src/ui`, `packages/rove-ui`) name colours the way shadcn does, so a shadcn theme fits them; `tailwind.css` points each name at the Rove variable a theme sets. App code outside `src/ui` may use either column, except the two marked rows.

| shadcn name (components) | Rove name | What it is |
| --- | --- | --- |
| `background` / `foreground` | `paper` / `ink` | page and body text |
| `muted-foreground`, `subtle-foreground` | (was `muted`), `subtle` | second and third text colour. **`text-muted` no longer exists as a text colour** |
| `primary`, `primary-soft`, `primary-foreground` | (was `accent`), `accent-soft`, `paper` | brand colour, its tint, text on it. **`text-accent` / `border-accent` no longer mean the brand colour** |
| `accent` | `hover` | hover wash |
| `secondary`, `selected` | `inset`, `menu` | control fill, selected row |
| `card`, `popover` | `surface`, `float` | card and floating surface |
| `border`, `border-strong` | `line`, `line-active` | lines |
| `destructive`, `ring` | `error`, `focus` | danger, focus outline |

`success`, `warning`, `info` are the same in both. `web-ui-gate` refuses `-muted` and `-accent` as a text or line colour.

## Scale & icons

- **Font sizes** (`tailwind.css` clears Tailwind's default scale — `text-xs`/`text-sm`/`text-base`/`text-lg`/`text-xl` do not exist): use only `text-meta` (12px), `text-body` (13px), `text-title` (14px), `text-display` (16px).
- **Font families**: `font-sans` for prose, labels, controls; `font-mono` for transcript meta rows (tools, folds, notices, timestamps, code).
- **Icons**: `<Icon name="copy" size="sm" />` (`packages/rove-ui/src/icon.tsx`). Sizes are `xs` 12, `sm` 14 (default, what an icon button had), `md` 16, `lg` 22, `xl` 28, and `narrow=` gives the size under 560px; every size draws the same 1.33px line. Only `icon.tsx`, `glyph.tsx` and `chevron.tsx` import `@tabler/icons-react`: a new icon is one line in the `ICONS` table there. When `web:align` says one icon in a bar carries too much ink, give it a `FIT` entry there instead of a different size at the call site.
  - Fold / directional chevrons: `<Chevron right={…} />`; symbols inside a line of text: `<Mark is="fold|down|back|check|x|…" />` (sized to the text).

## Chat & transcript building blocks

When adding or changing anything in the chat transcript or composer, pick from this list first:

| Need | Use | File |
| --- | --- | --- |
| Expandable summary row (`N tool calls`, notices, tool details, thinking, live notes) | `<ChatFoldRow>` (`ToolRow`, `NoticeRow`, `Thinking`) + `CHAT_TOOL_FULL`, `CHAT_FOLD_BODY` (`pl-6`) | `packages/rove-web/src/ui/chat/transcript-row.tsx`, `packages/rove-web/src/ui/chat/transcript.ts`, `packages/rove-web/src/transcript/transcript-parts.tsx` |
| Single tool / status / compacting line | `<ChatRow>` (`ToolRow`, compacting; `TurnStatus` for the line above the composer, which keeps its own clock and store so a tick never draws the thread), `CHAT_TOOL_NAME`, `CHAT_TOOL_TEXT`, `CHAT_TOOL_FAILED` | `packages/rove-web/src/ui/chat/transcript-row.tsx`, `packages/rove-web/src/ui/chat/transcript.ts`, `packages/rove-web/src/transcript/transcript-parts.tsx`, `packages/rove-web/src/transcript/live/turn-status.tsx` |
| Text of a tool or status row: always one line, never a hover title. A file (`file`) gives up its folder first, then the middle of its name, so the extension stays | `<RowText text file>` | `packages/rove-web/src/ui/chat/transcript-row.tsx` |
| What a tool call does, in words (never a command or script as written) | `stepBrief` | `packages/rove-web/src/transcript/live/step-brief.ts` |
| Inline running / ok / failed / fold indicator | `<ChatRowLeadMark lead="fold" \| "running" \| "ok" \| "failed" />`, shimmer `CHAT_TOOL_TEXT_RUNNING` / `LIVE_STATUS_TEXT`, waiting `<Dots />` | `packages/rove-web/src/ui/chat/transcript-row.tsx`, `packages/rove-web/src/ui/chat/transcript.ts`, `packages/rove-ui/src/dots.tsx` |
| Session / bot / worker status glyph | `<StatusGlyph status={…} />` (switches `StatusDots` / `StatusOrb`) | `packages/rove-web/src/ui/status/status-orb.tsx`, `packages/rove-web/src/ui/status/status-dots.tsx` |
| Status text tones | `TONE` (`text-success`, `text-warning`, `text-destructive`, `text-subtle-foreground`), `chatNoticeStatus` | `packages/rove-web/src/ui/status/tone.ts`, `packages/rove-web/src/ui/chat/transcript.ts` |
| Turn-level spacing (messages, notices, compaction, interrupted) | `mt-4` (`chatTurnClass`, `chatNoticeClass`, `chatCompactionClass`, `CHAT_INTERRUPTED`) | `packages/rove-web/src/ui/chat/transcript.ts` |
| Consecutive activity / in-turn row spacing (tools, folds, notices, thinking, unsent alert) | `CHAT_ROW_STEP` (`mt-0.5 first:mt-0`), `CHAT_ROW_AFTER_SAID` (`mt-2`), `CHAT_UNSENT`; body indent `CHAT_FOLD_BODY` (`pl-6`) | `packages/rove-web/src/ui/chat/transcript.ts` |
| Buttons & composer controls | `Button`, `ChatBar`, `ChatChip`, `SendOrStop`, `ContextRing`, `PickerMenu`, `QueueTray`, `QueueRows`, `JumpToLatest`, `TermComposerBar` | `packages/rove-ui/src/button.tsx`, `packages/rove-ui/src/chat-composer.tsx`, `packages/rove-web/src/ui/chat/term-composer.tsx` |

## Pages: one frame, one look per element

| Element | Use | Rule |
| --- | --- | --- |
| Page frame and head | `<Page title note tools primary>`, `<PageTabs>` (`ui/shell/page-frame.tsx`) | The title is the sidebar's name for the page. One muted line under it at most. The page's main action is `primary`: top right on desktop, the bottom bar on a phone. Switches and secondary buttons go in `tools`. `fill` for a page that scrolls inside itself, `wide` for a board |
| Nothing here | `<PageEmpty action>` for a page or a tab of one; `HINT` / `PLACEHOLDER_LINE` inside a panel, menu or dialog | One sentence, and an action only when the page head has no button for it |
| A read failed | `<SectionPending failed error onRetry>` | Same line and Retry everywhere, also above values that are still shown |
| An action failed | `<ErrorLine>` | Never a hand-coloured `text-error` paragraph |
| List row | `pgRowClass`, `PG_ROW_*`, group label `PG_GROUP_LABEL` | Row actions are icon buttons with `aria-label` and `title`, in `pgRowActionsClass` |
| Confirm inside a page or card | `<ConfirmInline>` | Opens in place on desktop and as a sheet on a phone. A dialog's confirm stays `ConfirmDialog` |
| Pick one of two or three | `<Segmented>` | Never two buttons with one coloured |
| Pick one of a few, or of a set that wraps | `<ChipRow>` (`ui/controls/chip-row.tsx`) | One tab stop; arrows and `h` / `l` move the pick. `look` and a chip's `body` draw the choices another way (the first page's agent icons), `tail` adds a last cell that is not a choice |
| Pick one of many | `<Select>`, or `PickerMenu` in the composer | Never a native `<select>` |
| Pick the workspace a page shows | `<ProjectPick>` (`ui/shell/project-pick.tsx`) in `tools` | A `Select` when there are two or more, plain text when there is one. Never a button that steps to the next one |
| Phone page | `<Page>`, or `<PhoneScreen>` for a settings overlay | Large title that shrinks into the top bar as the list scrolls; content runs under both bars; every left edge at 16px. A page never draws its own title or back button |
| Phone list | `<PhoneGroup label>` with `<PhoneListRow>`, `<PhoneNavRow>` or `<PhoneStatusRow>`; shared desktop rows get the same card from `PG_LIST` / `SETTINGS_ROWS` | One card per group. Mark, text and trailing value each keep a column; separators start at the text (`data-rule`, or `--rule-x` on a hand-made row) and run to the right edge. Only a row that opens something ends in `<PhoneChevron>` |
| Phone row text | Title first, up to two lines; then what happened, then where | Never a path before the title, a text bullet, or a state its group label already says |
| Phone tab bar | `<PhoneTabBar>` | Every icon has a caption, its count sits on the icon's corner, and its dot sits beside the icon, inside the selected pill. The bars are translucent, and solid without `backdrop-filter` or with reduced transparency. Tapping a tab plays its icon's one short action (`tab-motion.ts`); nothing else sets it off |
| Phone bulk action | A quiet button in the title's `trailing`, 44px high | Asks with `<ConfirmInline>` when it cannot be undone |

## A click shows before the server answers

| | ① Change at once | ② Show a placeholder | ③ Only wait | ④ Ask first |
| --- | --- | --- | --- | --- |
| Use for | Changing something already on screen: a switch, a choice, a tick, a rename, an order, marking handled, a move that can be undone | Creating something new: a message, a tab, a board item | A result the other side computes: sync, fix checks, run, install, save a password, check before archiving | Cannot be undone: delete, land/merge, dissolve, reset |
| On press (0 ms) | Final state | Placeholder in the final position: `opacity-60` + `<Dots />`, not clickable; the input clears | The button ignores presses; **not `disabled`** (focus would drop), use `<Button busy>` | The confirm dialog opens at once, waiting for no request |
| While waiting | Nothing else; do not disable other controls | It is the placeholder | After 300 ms the text becomes `<Dots />` (`Button busy` has this delay). For menu items see `once` | Confirm buttons follow ③; Cancel and Esc do nothing |
| Success | No toast; a removed item gets an Undo toast | The placeholder turns real in place | No toast when the result is visible | The dialog closes |
| Failure | Back to the previous value + `toast(…, "error")` naming the action and why | The message stays marked "not sent · retry"; other placeholders disappear, the text returns to the input, error toast | `<ErrorLine>` in dialogs and forms, otherwise an error toast | The dialog stays, `<ErrorLine>` |
| Repeat press | First press sends at once; later presses only change the shown value, then the final value is sent once after the reply | One press creates one | Second press does nothing | Second press and Enter do nothing |
| How to write it | `model.act` (task list/tabs), `ahead` (`useRemembered` lists), local `createStore`/`useState`, or return the Promise from a control handler | The surface's own placeholder store | `<Button busy>` / `once(key, label, run, on)` | `ConfirmDialog` / `ConfirmInline` (already) |

Three hard rules:

1. The only waiting mark is `<Dots />` (`@sma1lboy/rove-ui/dots.tsx`). No spinner, no new animation.
2. One wait shows in one place. When the row shows the three dots, no toast, and vice versa.
3. A function that sends a request must reject when it fails. After `catch` shows a toast, `throw err`; returning `false` or `.catch(() => {})` is not allowed — controls need the rejection to know to roll back.

**① Which shape to use**, read mechanically from how the value is read in the UI:

| How the list is read | Shape |
| --- | --- |
| `model.tasks` (task rows, inbox `attention`) | `model.act(op, args)`, with an entry in `EDITS` in `lib/optimistic.ts` |
| `useRemembered(source, op, params)` | `ahead(source, op, params, change, send)` — `op` / `params` match the read exactly |
| Its own `createStore` or `useState` | Set the changed value first and keep the previous one; on rejection write the previous one back and toast |
| A switch, segmented, dropdown or radio control's value | Return the Promise from its handler to the control (`useHeld`), nothing else |

`test/act-on-click.test.ts` refuses a new write that does none of these; `// act-ok: <reason>` is for one that needs none.

**Fewer words.** A choice the user can undo takes effect on the pick: no second button, no confirm; show an Undo toast when something left the screen. Ask first only for what cannot be undone, what reaches other people, or what costs money.
Text under a control says only what its label does not: scope, default, what is lost. If a control needs its sentence to be understood, change the control.

## Loading: one look for every region that shows bridge data

A region that shows something read from the bridge has three looks and no others. The owner asked for this after seeing a list blur into focus on one page and pop in on the next.

| State | What it shows | Use |
| --- | --- | --- |
| No value yet (no reply, nothing remembered) | Pulsing bars where the content will be, about as tall as it will be, so nothing jumps when it lands | `<Pending rows={n} />`, or a hand-shaped placeholder built from `PENDING_BLOCK` when the region has a distinctive shape (`ContextPending`) |
| A remembered value the bridge has not confirmed | The real content, dimmed and slightly blurred | `<Stale stale={read.stale}>`, or `staleClass(read.stale)` plus `aria-busy` on a container that already exists |
| Loaded | The same wrapper, sharp. It comes into focus from a blur when it mounts | the same `Stale` / `staleClass` |

- Read with `useRemembered(source, op, params, { poll, cue })` (`packages/rove-web/src/lib/remembered.ts`). It returns `{ value, stale, failed, error, reload }`. Do not hand-wire `useState(() => lastReply(...))` plus an effect, and do not add another private `useRead`.
- A machine that is offline: pass `hold`, so nothing is sent to it. What was read before stays sharp, and one line names the machine (`compare-view.tsx`).
- Mount the wrapper when the value arrives (`value ? <Stale …> : <Pending …>`), and give it a `key` when the person switches what it shows (a tab, a segment, a picked repo or bot), so it blurs in again.
- A read that fails stops the placeholder: show the reason and a Retry (`SectionPending` in `ui/controls/stale.tsx` does both). Bars that never end tell the person to keep waiting.
- No "Loading…" line and no blank hole. The empty-state sentence ("No routines yet") shows only after a reply that is actually empty.
- Page chrome (title, toolbar, buttons) stays outside the wrapper. A `filter` breaks `position: fixed` and sticky children while it is on, so wrap the list or body, not a container that holds menus or sticky bars. Terminals, canvases, iframes and the chat transcript are not wrapped.
- An op whose last reply should survive a reload goes into `KEPT_OPS` in `remembered.ts`. Small lists only: no diffs, file contents or transcripts.
- A chat keeps its own copy: a single bot in `transcript-load.ts`, a group in `bot-group-messages.ts` (`heldTurns`, `keepGroup`). Both show all their latest messages at once on first open, on return and after a reload; `bun run --filter rove-harness e2e:chat-open` fails when either does not, and `pre-pr` runs it when those files change. A chat with more history than one page sits at the bottom of its thread, so earlier pages load above the newest message without moving it; coming back reads on from where the copy ends (`refresh`) and never replaces it with the newest page, and the copy stored for a reload is the last pages that fit `KEPT_CHARS` (`transcript-kept.ts`). A single bot left while reading earlier messages opens again on that message (`transcript-place.ts` keeps the row and its offset per bot tab for the browser session, saved once scrolling stops, never per frame); a reply that arrived meanwhile turns `JumpToLatest` into "New messages", and a reader at the newest message keeps following. A message row draws again only when its own entry, its own tool calls' results, or a prop every row shares changes (`entryUnchanged` in `transcript-entry.ts`), so a new reply costs the same in a long chat as in a short one; `e2e:chat-open` counts the components one reply draws. A new per-row prop must be a stable value, not a closure made per render. `bun run --filter rove-harness bench:chat` times first open, return, reload and scrolling back on the demo's long chat (`demo.html?bots&long&lag=150`), or on a real one with `--url`; on a phone a reload stays in the chat, timed as its own row, apart from going back to the list and opening it.
- To land on one Kanban card set `kanbanFocus` (`ui.ts`) and open the Kanban page; to return to one group message or board item set `groupAt` and call `openGroup`. A hand-off link opens `followUpDialog` first and never navigates by itself.
- An old group message is opened with `usePeek` (`bot-group-peek.ts`): `bots.groupAround` returns the few turns around it and the chat draws those in place of its own list, which it leaves untouched. Never page through history to reach a message. Search in a group is `SearchPane` (`bot-group-search.tsx`) on `ToolbarSearch` and the `ui/shell/search.ts` row classes; it says "none" only when the whole history was read. `e2e/web-group-find.ts` (part of `e2e:chat-open`) covers both at 1440 and 390 on `demo.html?bots&archive`.
- In a group, only the owner moves something from talk to the board or out of the group: a bot's list is an `offer` on its reply (`OfferCard`), a hand-off goes through `handOffDialog` and `bots.handOff` with one message ref or board item id, and the server reads the text. Do not add a path where bot text or a client-supplied body writes the board or starts work.
- On a phone a reload reopens the session, bot chat or group that was on screen, and only that one (`phone-return.ts`: `chatOnScreen` records it, `resumesChat` checks it against the kept page, group and selection); going back to the list clears it. Each browser tab keeps its own screen and open file (`phone-place.ts`). A link (`?task`, `?space`, `?prompt`) wins, a session no longer listed gives way to the list (`settleReturn`), and a screen that breaks twice right after coming back is not opened again (`opensAgain`); `e2e:phone-return` walks these. `Recent` names and opens the last chat, group or bot. `bun run --filter rove-harness e2e:bot-return` walks it at 390 and 1440 on the demo.
- Nothing-here states in the demo: `demo.html?bots&bare` has bots and no workspace, `demo.html?bots&empty` has workspaces whose boards hold no issue (`demo/bare.ts`).
- Check each state in the demo: `demo.html?bots&load` shows a switch (Loaded / Slow 1.5 s / Never answers / Fails / Forget last values) that holds back every reply except the ones the shell needs.

## Alignment

`bun run web:align` opens the demo (`demo.html?bots`) in Chromium at 1440 and 390 wide and fails when two things that read as one line, one size or one rhythm differ by more than 0.5px: row and section-title left edges, trailing icons, heights of controls in one bar, gaps between siblings. `pre-pr` runs it for any change under `packages/rove-web/src/`. `bun run web:align -- --audit` adds 1280, 760, 320 and dark, and loosens the limits to list candidates without failing. The same run fails when the page or a chat thread is wider than what it shows (`scrollWidth` past `clientWidth`): content that cannot wrap has to truncate or scroll inside its own box.

- A failure names the two elements and writes `<view>.marked.png` with both outlined. Fix it by making both use the same `src/ui` primitive or token, not by nudging one number. Do not add to `KNOWN_ON_MAIN_ONLY_SHRINKS` in `packages/rove-harness/e2e/web-align.ts`; that list only shrinks.
- Mark a toolbar with `data-align-controls` when its buttons, search fields and tab groups should share a height. The browser check compares visible controls on the same line, including wrapped fields.
- Things that must start on one vertical line but sit too far apart in the tree for the check to pair them: put `data-align-left="<name>"` on each and `data-align-scope` on their common container. Side panels do this (`"panel"`: column title and view body, both on `PANEL_GUTTER`). `data-align-right="<name>"` does the same for right edges. Declared lines fail over 0.1px. `data-align-one-line` on a row fails when its parts wrap onto a second line. Rows of a tree carry `data-align-level={depth}`: neighbours of different depth are not compared.
- A new surface, row kind or state goes into the demo fixture (`packages/rove-web/src/demo/`) and, when it needs a click to reach, into `SCENES` in `web-align-scenes.ts`. What the demo cannot show, the check cannot guard.
- Legitimate exception (art, a terminal, free-form content): `data-align-skip="<reason>"` on the container.

| Need | Use | File |
| --- | --- | --- |
| Side-panel column title and view body | `PANEL_GUTTER` | `packages/rove-web/src/ui/shell/panel.ts` |
| Section head, row and foldable section in the Files panel (one left line, one right line, icon buttons in one column) | `PaneHead`, `PaneLine`, `PaneSection` | `packages/rove-web/src/ui/shell/pane.tsx` |
| Page list row: title and when on the first line, details on the second (sessions, issues, PRs to review, routines) | `pgRowClass`, `PG_ROW_LINE`, `pgRowNameClass`, `PG_ROW_WHEN`, `PG_ROW_SUB` | `packages/rove-web/src/ui/shell/page.ts` |
| First block under a page title (12px below it), and the tabs-and-search bar of a list page | `PG_LIST`, `PG_TOOLBAR` | `packages/rove-web/src/ui/shell/page.ts` |
| Indent under a transcript row lead (fold bodies, markdown lists) | `CHAT_FOLD_BODY`, `MD_LIST` (on the `6` / 24px rail); reply prose and its actions (`CHAT_SAID`, `CHAT_FOOT`) start on the row lead's edge, so the column is inset the same on both sides | `packages/rove-web/src/ui/chat/transcript.ts` |
| Composer toolbar horizontal inset | `CHAT_BAR` (`BAR_INSET`) | `packages/rove-ui/src/chat-composer.tsx` |
| Queued messages, first inside the message box | `QUEUE` band in `TermComposerBar`, holding `QueueTray` | `packages/rove-web/src/ui/chat/term-composer.tsx`, `packages/rove-ui/src/chat-composer.tsx` |

## Evidence for a UI change

Attach a screenshot of the whole page at desktop and phone width, not a crop of the element you changed: a crop cannot show that the thing next to it moved. `bun run web:align` leaves full-page shots of every view in `.scratch/web-align/`.

If an exception to `scripts/web-ui-gate.mjs` is genuinely unavoidable, mark the line with `ui-ok: <reason>`.
