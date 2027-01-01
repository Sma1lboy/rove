# Keybinding decisions

The reasoning behind Rove's chord placements, newest first within each topic.
Chord placement is an **owner decision** (see the rule in
[`AGENTS.md`](../../AGENTS.md)); this file is where each resolution and its
reasoning is recorded so the next agent has the context.

The user-facing vocabulary lives in [`../KEYBINDINGS.md`](../KEYBINDINGS.md).
`F1` renders the live keymap and is authoritative over both.

## Tab keys work while you write (web)

**2026-12-31 — owner approved** (「ABCD应该都要做」, on the option 「在输入框里也能切标签」). A session opens with the cursor in its message box, where `ctrl+1`–`9`, `ctrl+[` and `ctrl+]` did nothing. They now switch tabs from any text field of the session. No chord moved. A chord is taken from a field only when its key writes nothing: letters, `alt` chords and a composition in progress stay with the text, also when someone binds a tab key to one. `ctrl+[` / `ctrl+]` in the code editor stay indent and outdent where `ctrl` is the editor's key (Linux, Windows), and `cmd+[` / `cmd+]` do in Rove Desktop on a Mac. A number with no tab is not taken from a field, so on Linux and Windows the browser still gets it.

## PROPOSED — Tab keys act on the block that has the keyboard

2026-12-29 · rove-web on a computer shows a session as blocks, each with its own tabs (chat, terminals, web pages, Files, Diff, Context). `ctrl+[` / `ctrl+]`, `ctrl+1`–`9` and `prefix` `w` keep their chords. They now step through, jump to or close a tab of the block that has the keyboard; before, they only knew the session's engine and shell tabs, and a web page or Files had no key. The line between two blocks takes the keys the side panel's grip had: `←`/`→` 16px, 64px with `shift`, and `↑`/`↓` on a line that lies flat. No chord moves the keyboard to another block or a tab to another block yet: the pointer does both, and a tab's menu has Move left, Move right, Split right and Split down. Rivet, the bot that dispatched the work, agreed to the change of scope. Awaits owner sign-off.

## PROPOSED — Open the queued messages from the keyboard

2026-12-22 · The TUI line that says how many messages wait for a session opens its list by click only. No key is bound. Proposal: `prefix` `s` (show queue) in the session pane, which nothing in the prefix table uses today. The list itself takes the keys every TUI picker takes: arrows, `enter` and `esc`. Awaits owner sign-off.

## PROPOSED — Web tab lists, pickers and controls follow the WAI-ARIA keys

2026-12-13 · `Tabs`, `OptionList` and `SearchList` in Rove UI now take their keyboard from UI SDK (`@ui-sdk/react`). New in rove-web: `←`/`→`, `home` and `end` move between tabs, which are one `tab` stop. In a picker, typing jumps to a choice, `↑`/`↓` wrap, `home`/`end`/`pgup`/`pgdn` move further, `space` picks, and in a search field the arrows wrap while typing stays in the field. These are the WAI-ARIA tabs, listbox and combobox patterns, so the keys are what a screen reader user and anyone used to native lists expect. Nothing that worked before moved: digits, `enter`, `esc` and `←` to go back, and `shift`/`cmd`/`ctrl`+`enter` to add a row, still do what they did. A list where you can pick several keeps one pick per press: each pick there runs an action (Mods), so `shift`+arrow ranges and `ctrl+a`/`cmd+a` are turned off. `Segmented`, `NumberField` and `ToolbarSearch` moved too: a segmented control is one `tab` stop that the arrows move through (radio group), a number field takes `pgup`/`pgdn` (ten steps), `home`/`end` (its range) and a held step button (spinbutton), and `esc` in a filled toolbar search empties it and keeps focus there, like a native search field. Resize grips on the session list and side panels became a `tab` stop (`separator`): `←`/`→` move 16px, `shift` with them 64px, and `esc` cancels a drag; a grip with no keyboard handler stays out of the tab order. The palette's `↑`/`↓` wrap. Menus fold case and accents when you type to jump, and the layer stack means `esc` closes the topmost menu, popover, dialog or sheet only, with focus going back to its opener. Plain buttons, switches and text fields stay native so `disabled`, outside-controlled events and `esc` in a settings field behave as before. Awaits owner sign-off.

## PROPOSED — Mod menu navigation

Use the mod page's existing ↑, ↓, Enter and Esc keys inside the popup. Keep the page cursor on the trigger so Esc dismisses one layer at a time.

## PROPOSED — Repeat the prefix to send it to the terminal

2026-12-11 · In a focused TUI or Web terminal, pressing the same prefix twice sends one literal stroke unless the pair already runs a command. This keeps readline’s start-of-line shortcut available with the default `ctrl+a` prefix and follows remapped prefixes. Only completed commands appear in the HUD.

## PROPOSED — Edit a session brief

2026-12-11 · In Continue and Run again, `tab` and `shift+tab` move between the brief and controls. Continue also takes `ctrl+e` to cycle engines, matching New session. Arrows and `h`/`l` keep choosing while the controls have focus. In the editor they move the cursor or enter text. The existing prefix chords and Enter confirmation stay in place.

## PROPOSED — Inbox `s` moves an item to Later or restores it

**2026-12-11 — owner sign-off pending.** In the Web and TUI Inbox only, `s`
sets the item aside. The same key restores it. This leaves `d` for handling
one item and `D` for handling active items. Both skip gates and `D` skips Later.

## PROPOSED: `cmd+backspace` and `ctrl+backspace` in a macOS terminal delete the line and the word

**2026-12-11 — PROPOSED, from issue #3206 (shipped in #3347); awaits owner sign-off.** On macOS, in rove-web and Rove Desktop, `cmd+backspace` with focus in an embedded terminal sends `ctrl+u` and `ctrl+backspace` sends `ctrl+w`, as Terminal.app, iTerm2, Ghostty and Warp do, so the engine deletes back to the start of the line or the previous word. Before, every `cmd` chord was kept for the browser, and nothing reached the engine. The sidebar's `cmd+backspace` (remove session) is unchanged: it only fires with focus in the sidebar.

## PROPOSED: `p` on an engine row opens its profiles

**2026-12-06 — PROPOSED, awaits owner sign-off.** In the terminal UI, Settings → Engines, `p` on an engine row opens that engine's profile list (only for engines with a config directory to isolate: Claude Code, Codex). Inside the list, `enter` on the last row adds a profile and `x` removes the one under the cursor, the same letter that resets or removes an engine one level up. `p` was unbound in Settings; `r`, `x`, `d`, `space` and `enter` on the row keep their meaning. The account list opened from the sidebar quota slot has no key yet: it opens by click only.

## PROPOSED: a recorded dictation key per browser

**2026-12-05 — owner request.** Settings → Voice → Dictation key records any key (`KeyboardEvent.code`) as the web dictation key, saved in that browser's localStorage; the right `cmd` / right `alt` stays the default and Reset returns to it. The owner picks it per machine, so no default chord moved. Holding the recorded key does not open the hold-for-shortcuts guide.

## PROPOSED: right `alt` for web dictation off macOS

**2026-12-05 — owner request.** Off macOS, dictation moved from the right `ctrl` to the right `alt` (`KeyboardEvent.code` `AltRight`), the key right of the space bar, where the right `cmd` sits on a Mac: on Windows laptops the right `ctrl` is far or missing. Its keydown and keyup are kept from the browser so a tap does not focus the browser menu. On AltGr layouts Windows sends a `ctrl` keydown first; dictation ignores a bare `ctrl` there.

## PROPOSED: the right `cmd` (right `ctrl` off macOS) for web dictation

**2026-12-05 — owner request.** Dictation moved from a bare `cmd` to the **right** `cmd` only (`KeyboardEvent.code` `MetaRight`, `ControlRight` off macOS): the owner uses the left one for many desktop shortcuts. It also works on the New session page, where the words go into the prompt and the key's grey hint and pill sit in the prompt box. Holding the right key no longer opens the hold-for-shortcuts guide; the left one still does.

## PROPOSED: a bare `cmd` (`ctrl` off macOS) dictates into the focused web session

**2026-12-05 — PROPOSED, the owner asked for a key for dictation; the key itself awaits sign-off.** In rove-web on a desktop browser, with voice hosted, the focused engine pane listens for the modifier pressed alone. Held past 300 ms it records and sends the take to that session on release; double-tapped (within 400 ms), it starts recording and the next single tap sends (a single tap used to start it, and stray taps sent silence that Whisper turned into "Thank you for watching"); `esc` while recording drops the take and is not passed on to the engine. Another key or a click during the press backs out, so `ctrl+c`, `cmd+k` and the rest keep working.

**Why `cmd` on macOS.** The owner named `ctrl` or `cmd`. In the browser, holding `ctrl` already opens the direct-shortcut guide, and a bare `cmd` does nothing in Rove or the browser. Off macOS `cmd` is the Windows key, so there it is `ctrl`, and a dictation hold closes the guide's pending timer. The Mac desktop app draws terminals natively and is not covered.

## PROPOSED: letters in an open web menu

**2026-12-03 — PROPOSED, owner sign-off pending.** While a menu is open in rove-web, a printable key with no modifier is the menu's. If it is the key printed beside an entry (`r` beside **Rename**), that entry runs and the menu closes. Otherwise the highlight moves to the next entry whose label starts with the letters typed in the last half second. `j`/`k`/`h`/`l` stay movement, so entries starting with those letters are reached by the arrows. A key that matches nothing still passes through to the page, as every letter did before. Web only: the TUI's menu keeps its keys.

Arrow keys and letters now move real focus onto the highlighted entry, so a screen reader announces it; closing the menu puts focus back where it was. A menu opened and used with the pointer never takes focus.

## PROPOSED: `/` searches settings in the Settings dialog

**2026-11-28 — PROPOSED, owner sign-off pending.** Inside Settings (both TUI and web), `/` focuses the search input. Typing fuzzy-matches setting names, descriptions, section/group titles, and keywords across all sections, listing matches in the right pane; `↑`/`↓` select a result, `enter` jumps to that section and focuses/highlights the target item, and `esc` cancels search before closing Settings.

**Why `/`.** It matches Rove's in-surface search key in the sidebar, `F1` help, and the Files pane, and was unbound in Settings. Settings-scoped only: nothing global is added or moved, and while a text input or the Feedback form holds focus `/` stays an ordinary character.

## New task → Open folder: `h`/`←` step back, `l`/`→` step in, `enter` selects

**2026-11-28 — owner sign-off.** Inside the New task composer's **+ Open folder…**
directory browser, when the filter/path input is empty, `h` / `←` (and
`backspace`) step up to the parent directory (keeping the cursor on the folder
just exited), `l` / `→` (and `tab`) step into the highlighted subfolder, and
`enter` confirms the highlighted folder. Owner explicitly requested these chords.

**Guard.** `h`/`l`/`←`/`→`/`backspace` are bound only while `Open folder…` is
active and the filter/path input is empty (checked against a sync ref so pasted
paths containing `h`/`l` never lose characters). Typing or pasting a filepath
hands every character straight to the input.

## Desktop app on macOS: ⌘W closes the window, not the app

**2026-11-28 — owner sign-off.** In the macOS desktop app, ⌘W (File › Close
Window) and the window's close button used to quit the app, because closing the
window meant quit. They now close the window only, as Mac apps do: the app and
its bridge stay up in the Dock, a Dock click reopens the window on the same
bridge, and ⌘Q quits and stops the bridge. Windows and Linux keep quitting
when the last window closes, since a windowless app there has nowhere to be
reopened from. No Rove chord moved; this is the platform's own menu item.

## PROPOSED: `t` shows the Files Changes tab as a folder tree

**2026-11-30 — PROPOSED, owner sign-off pending.** With the Files pane focused
on the Changes tab, `t` switches the changes between the flat path list and a
folder tree (folders open, single-folder chains on one row, `h`/`l` fold); `t`
again switches back. The cursor stays on the row it was on, and the choice
holds across task switches. A `[t] tree view` / `[t] list view` chip under the
legend does the same with the mouse, so nothing depends on the chord.

**Why `t`.** It names the view, and it was free in the Files scope (the
sidebar's `t` sort is a different scope). Files-scoped only: nothing global is
added or moved.

## PROPOSED: `.` hides dot entries on the Files All tab

**2026-11-29 — PROPOSED, owner sign-off pending.** With the Files pane focused
on the All tab, `.` hides every file and folder whose name starts with a dot,
and a line under the tabs says they are hidden; `.` again shows them. The
cursor stays on the row it was on. Changes and search are unaffected.

**Why `.`.** The key names what it hides, and it was free in the Files scope.
Files-scoped only: nothing global is added or moved.

## PROPOSED: `/` searches file names and text in the Files pane

**2026-11-26 — PROPOSED, owner sign-off pending.** With the Files pane
focused, `/` opens a query row. One query lists the files whose name contains
it, then the files whose text does (marked `≡`). `↑`/`↓` move, `enter` opens
the highlighted file, `esc` closes the row and brings the tree back.

**Why `/`.** It already means "search this list" in the sidebar and in `F1`
help, and it was free in the Files scope. Files-scoped only: nothing global is
added or moved. While the row is open the bare-letter Files keys stand down so
they type into the query, as in the sidebar.

## PROPOSED: `ctrl+a` `tab` goes back to the previous task

**2026-11-24 — PROPOSED, owner sign-off pending.** `ctrl+a` `tab` re-enters
the task you were on before the current one; pressed again, it returns, so two
tasks you are switching between are one chord apart. A task you since archived
or are deleting is not a target, and with nothing to go back to a toast says so.

**Why `tab`.** It is the usual "switch to the last thing" key, and it was free as
a second stroke. Prefix-only, so it works from inside the engine terminal
without taking a key from the engine. Nothing existing moves.

## PROPOSED: `D` acks every ATTENTION item in the Inbox

**2026-11-07 — PROPOSED, owner sign-off pending.** In the Inbox (TUI dialog and
web dialog), `D` (shift+d) acks every ATTENTION row at once, as `d` does one.
The owner asked for an "ack all" with web and TUI behaving alike; the web also
has a `[ ack all ]` button.

**Why `D`.** It is `d`'s plural, as `D` (diff everything) sits next to `d` (one
file) in the Files pane. Inbox scope only: nothing global is added or moved.
Open decisions are skipped, as `d` skips them.

## PROPOSED: digits `1`-`9` pick a model in the web composer's open model menu

**2026-10-24 — PROPOSED, owner sign-off pending.** In the web New session
composer, while the model/effort menu is open and focused, `1`-`9` pick that
row of the model list (the claude.ai/code convention the owner asked to match).

**Scope.** Menu-local only: the keys do nothing anywhere else, no global chord
is added, and nothing is moved. Arrows move the highlight, Enter picks, Esc
closes. The prompt box keeps every digit as an ordinary character.


## `h` / `l` mirror `←` / `→` wherever they navigate

**2026-10-02 — plain `h` / `l` are added as alternatives to `←` / `→` in every
dialog and page where the arrows move you sideways. Owner request.** Owner
asked for exactly this in the turn that produced it, so it is signed off.

**Why.** Vim muscle memory: `j`/`k` already mirror `↑`/`↓` in the sidebar,
files, inbox, diff review and every page, so the horizontal pair was the
missing half. The chords are pure ADDITIONS — the arrow keys keep working and
nothing is moved — so they cost no existing muscle memory.

**Where.** The new-task selector fields, the engine/effort picker, the
issue-detail status/engine/jump rows, the automation schedule segments, the
Kanban board cursor, and the quick-task composer's attempts/engine chip rows.
Several dialogs (new-conversation, run-again, confirm, Settings) already had
the pair.

**Guard.** Each chord sits behind the same scope as its arrow twin, so `h`/`l`
are live only where `←`/`→` are and never while a text field, the composer, or
`/`-search owns the keyboard — there they stay ordinary letters.

**Exception.** The sidebar's `right` (focus the engine pane) gets no `l`: `l`
is already the sidebar's "open the row under the cursor". There is no sidebar
`left`, so no `h` either.

## `ctrl+<digit>` is tab N of the current task

**2026-09-25 — `ctrl+1`…`ctrl+9` switch to the current task's Nth tab, and the
folded rail prints that number on each tab.** Owner call.

**Why.** The folded rail's cell stood for a task, so a task with several chat
tabs could show only one state: a second chat finishing or waiting was
invisible folded. The fold now draws one cell per tab, coloured by that tab's
state, and the cell's digit is the tab's position. `ctrl+[` / `ctrl+]` already
step through the same list; the digit is the direct form of that cycle.

**Why this address holds where the task jump did not.** The removed task
digits counted a list that reordered and outgrew nine slots. A task's tab order
is its own, only moves when the user moves a tab, and rarely passes nine. The
number means the same thing folded, expanded and in the tab strip.

**Cost.** The chords are reserved out of terminal passthrough again, taking
`ctrl+<digit>` from the engine and shell under kitty. On a legacy terminal
nothing is lost: `ctrl+1` / `ctrl+9` send nothing and `ctrl+2`…`ctrl+8` arrive
as other keys (`ctrl+3` = `Escape`), which keep passing through. The hold-ctrl
guide shows the run as one `1-9` row.

## Task jump digits removed

**2026-09-22 — `ctrl+2`…`ctrl+0` and the per-row digits are gone, in both the
expanded tree and the folded rail.** Owner call: unused.

**Why.** The feature's case rested on the `recent` sort, where the list
reorders as you switch and a digit reads as distance from where you are. Under
the default project-grouped sort the order is static and only the first nine
tasks get a number, so with a couple of dozen tasks the column was noise.
Hiding the digits but keeping the chords was rejected: an unprinted positional
chord is exactly what the 2026-07-29 entry said makes the feature unusable.

**What it gives back.** The chords were reserved out of terminal passthrough;
`ctrl+2`…`ctrl+8` (C0 bytes such as `ctrl+3` = ESC, `ctrl+8` = DEL) reach the
embedded engine and shell again. Tasks are still reached with `f7`, the rail,
`ctrl+q` + `j`/`k`/`enter`, and search. The folded rail's default style moves
from `digits` to `glyphs`; a saved `digits` preference falls back to it. A
stale `tasks.jump` keymap override now warns as an unknown binding id.

**When it could come back.** If the `recent` sort becomes the default, or a
jump is designed around a stable address rather than list position. The two
entries below are the design it would start from.

## `ctrl+<digit>` numbers TASKS, not rows

**2026-09-21 — the jump digit is anchored on the sidebar's shared group
structure, so slot N is the same session whether the rail is folded or not.
Tab rows stop carrying a digit; routine sessions never carry one.** Owner call.
No new or moved key: the same `ctrl+2`…`ctrl+0`, now addressing a different
thing.

**What was wrong, in two layers.** The chord was registered inside
`SidebarTree`, and folding the rail unmounts that component — so the folded
rail printed a digit on every row while `ctrl+2` did nothing at all. That was
the bug. Underneath it was the design fault that made it possible: the digit
was a position in each surface's RENDERED ROWS. The expanded tree draws a row
per tab as well as per task; the fold draws one cell per task. Counted over
rows, the same slot named a different session in each state, and no amount of
registering the chord in both places would have fixed that.

**The resolution.** The two surfaces already share one answer for which
projects and tasks exist and in what order (`project-groups.ts`, the shared
structure the folded rail was fixed to read in the same change). The digit now
counts THAT: `jumpTaskIds` numbers the groups' own tasks, both surfaces resolve
against it, and each prints the number on whichever row stands for the task.
Presentation stays free to differ; the address does not.

`use-task-jump.ts` registers the chord, called by both surfaces. The rejected
alternative was hoisting registration to `HostSidebar`, above the
collapsed/expanded fork, with the mounted surface publishing a resolver through
a ref the way `cursorTaskIdRef` serves the host's `b`/`v`/`o` chords. That
guarantees the chord EXISTS whenever the sidebar does — the failure that
happened — but not that it AGREES with the digits on screen, because the host
has no list to check against. Anchoring on the shared structure gets the
agreement; putting the hook beside the renderer that prints the number keeps a
bare `SidebarTree` (the `dev:mock` bench, the render tests) working.

**What it costs, and what was weighed.** A digit no longer reaches a specific
TAB. Before this, `ctrl+3` on a task with two tabs opened its first tab; now it
opens the second task. Tabs are reached with `ctrl+[` / `ctrl+]` and with
`j`/`k`/`enter` down the tree, both of which a folded rail cannot offer either
— so the capability that was lost is one that only ever existed in one of the
two states, which is what made it the wrong thing to address by number. The
binding's own id has always been `tasks.jump`, and its description in
`keybindings-sidebar.ts` has always read "jump to the TASK showing that digit";
the implementation was the odd one out.

**Three consequences worth knowing:**

- **Routine sessions take no digit in either state.** There are as many of them
  as their schedule has fired, and they would push the tasks a person opened
  themselves past the ninth slot — the last one with a digit at all. The
  expanded tree already folded them behind a count row; the folded rail now
  omits them too (same owner call), so neither surface spends a number on one.
- **The "↩ recent" row stopped eating a slot.** It printed no digit but sat in
  the list the digits were counted over, so in narrow mode every row below it
  answered to a number one higher than it showed. Nothing about that was
  intended; it fell out of counting rows.
- **A `/` query still renumbers.** Search prunes the tree and the digits follow
  the rows that survived, which is the point — you read the number off the row,
  you do not remember it (`jump-digits.ts`). There is no folded counterpart to
  disagree with while a query is open, and at rest the two lists are identical
  again.

Pinned in `test/render/sidebar-fold-parity.test.tsx`: a digit names the same
task in both states across plain rows, tabs, a scratch session with tabs (whose
number the tree prints on its first tab row, having no worktree row of its
own), and routines; plus the recent row and the search cases above. The
committed sidebar frame goldens carry the visible half of the change.

## Tab in the New task dialog's repo field

**2026-09-03 — `tab` completes the highlighted suggestion in place; a second
`tab`, with nothing left to complete, advances the field as before.** Owner
call, made from the report that drove it: the dialog had no key that finished
a suggestion and STAYED. `enter` picked-and-advanced, `tab` advanced, so a
user who typed `a`, saw `academic-…` under it and pressed the key that
finishes things in every shell they own landed on `from branch` with `a`
still in the repo box — and had to click back to keep typing.

Why `tab` rather than a new chord (the two alternatives the owner weighed
were `→`-at-end-of-line, fish-style, and a dedicated chord): the shell
bargain is already `tab`'s, and layering completion under advance costs no
new key and no muscle memory — a key that means "finish this for me" ends by
finishing the field when there is nothing else to finish. `→` was rejected as
the more hidden of the two (it means cursor-right inside an input every other
moment), and a dedicated chord as one more thing to remember for a dialog
that should feel like a prompt.

Scope: both of the dialog's path fields — the Existing tab's repo and the
Clone tab's parent dir, which are the same drill-down picker; a key that
walked one but not the other would mean two things inside one dialog. Only
while the dropdown is on screen, though: the guard is the picker's own render
condition, so `tab` keeps its plain meaning everywhere else. Browse rows complete one directory DOWN, with
the trailing slash that re-points the picker at the children (the walk is the
point); saved rows complete to the repo name and close the dropdown, because
nothing lives under a repo. Both modes complete toward the row the cursor is
ON, which is what `enter` and `↑`/`↓` already meant.

## New task from anywhere

**2026-09-03 — `prefix+n` opens New task from anywhere; the sidebar keeps
bare `n`; there is no direct `ctrl+n`.** The 2026-09-02 direct `ctrl+n` was
gated to non-input surfaces so the embedded terminals kept readline/emacs
next-history, which made it unreachable from exactly the place the owner is
usually looking — the engine pane. The owner's call: move it behind the
prefix. The prefix's first stroke never passes through, so `ctrl+a` `n` works
inside the terminal too, and `ctrl+n` reaches the PTY unconditionally. The
`yieldToPassthrough` mechanism stays for future direct chords.

## Prefix tap presentation

**2026-08-28 — the prefix has tap behavior only. Every tap opens the complete
command guide; Settings chooses whether Rove also marks current clickable
controls, and the combined presentation is the default. No action chord is
added or moved (latest owner resolution: the guide and on-screen entries may
coexist).**
Each existing control names the stable binding id for the action it already
performs, then resolves the displayed direct or prefix sequence through the
live keymap and current binding stack. Rebindings therefore update the badge,
while unbound or modal-blocked actions disappear instead of showing stale
help. The current anchors are New task, Inbox, Kanban, Automations, Files, Create
PR, and Settings.

The full-width guide is derived from the dispatcher's armed options, not a
second hand-maintained action list, so it covers every currently reachable
prefix binding without collapsing labels into the sidebar width. Clicking a
row invokes a typed action only after the dispatcher confirms that the same
action and stroke are still armed, in the same terminal-passthrough boundary,
and reachable under the current LIFO and modal rules.

The setting is presentation-only and persists in the UI state. The dispatcher
still owns the single prefix session: tap arms it, the next stroke resolves it,
and Escape, a miss, focus change, or timeout clears it. Both settings subscribe
to that same armed state, so switching the display does not add a second input
state machine or require terminal key-repeat/release reporting. The combined
default keeps spatial teaching on existing controls while the guide remains a
complete reference and clickable mouse entry.

## Hold ctrl to reveal direct shortcuts

**2026-09-01. Holding either Ctrl key for 400 ms opens the Ctrl follow-up
guide.** The owner confirmed that the panel answers one question: while Ctrl is
still held, which next keys do something? The guide therefore reads reachable
direct bindings from the current Binding Stack, keeps only exact
`ctrl+<single-key>` chords, and displays the key after `ctrl+`. Bare keys,
F-row keys, multi-modifier chords, and prefix second strokes stay out. One
synthetic row shows the current prefix's follow-up key as "More commands
(prefix)"; it does not create a binding. The 400 ms threshold is a default,
subject to tuning — the owner signed off on the panel's semantics, not on that
number.

The live keymap remains the only direct-chord list, so rebindings and
pane-specific reachability stay accurate. A page or dialog barrier shrinks the
guide to the Ctrl chords that remain dispatchable in that context.

The guide opens while an embedded engine terminal has focus. This is a discovery
hint, not a modal input state. Releasing Ctrl or pressing any other key closes
it, and the next key still follows the ordinary Rove or PTY path. Rove consumes
bare modifier events before composer and PTY forwarding, so requesting kitty
keyboard modifier events cannot type their key names into either input.

Terminals without kitty keyboard protocol support silently keep the legacy input
path. The hold gesture is unavailable in Terminal.app, xterm.js, and inside
tmux. Existing shortcuts and terminal bytes are unchanged there.

## Repo context filter — removed, chord revoked

**2026-08-16 — `ctrl+p` repo filter removed entirely (owner call, same
turn as review).** PR #459 shipped a sidebar repo context filter on
`ctrl+p` (cycle all → each project → all). The owner rejected both the
chord (`ctrl+p` shadows readline/in-engine previous-history) and the
feature itself: the eventual "session" concept is a **combination of
repos**, not a single-repo filter, so a per-repo cycle is a shape that
would have to be undone anyway. Removed rather than re-homed behind the
prefix — YAGNI. If cross-repo grouping returns, it starts from the
session-as-repo-set design, not from this filter.

## Session resume — inert row deleted

**2026-08-27 — `chat.session.resume` (`ctrl+y` / prefix `y`) removed
(issue #55).** The row shipped in #220 with full i18n but no handler was
ever registered, so F1 advertised a chord that did nothing when pressed.
Deleted the table row and both locale strings rather than wiring it up:
the interaction shape (a `/resume`-style session picker) is an owner
product call — first-open auto-resume was already reverted once — and an
advertised-but-dead chord costs the keymap's credibility. Docs had
already dropped it in PR #575. To revive it, the row, the
chord-selection rationale ("yank from history"; `ctrl+r` is the prompt
history palette, `ctrl+h` is the backspace byte), and the i18n strings
are in git history at `2360b2e48`.

## Sidebar dead keys cleanup (issue #67)

**2026-08-29 — `sidebar.sort` (`t`) wired; `sidebar.previewToggle` (`i`),
`sidebar.projectFilter` (`ctrl+p`), and `tasks.toggleKeys` (`?`) removed.**
All four were advertised in F1 but had no handler. `t` was the cheapest to
connect: the global sort preference (`activeSortMode`) and its toggle already
existed in `useSidebarHostState`; the missing piece was a keybinding handler
and plumbing the sort mode into the tree sidebar so `recent` actually reorders
worktrees by `updatedAt`. The other three were product calls with no current
implementation:

- `sidebar.previewToggle` (`i`) described a live read-only task preview rail
  that was never shipped.
- `sidebar.projectFilter` (`ctrl+p`) described a per-repo filter; the design
  moved away from single-repo filters toward session-as-repo-set, and the
  chord was already revoked once (see "Repo context filter" above).
- `tasks.toggleKeys` (`?`) folded the standalone Tasks pane's footer legend;
  that pane no longer exists in the React workspace.

Removed the rows and their i18n strings rather than leaving dead entries in
F1. If any of the features return, they need a fresh chord decision recorded
here.

## The unified new-conversation dialog

**2026-08-10 — one dialog for every "start a new chat" shape (issue #7),
owner-signed-off in the same turn.** Opening a conversation used to be four
chords spreading three orthogonal switches (destination × context × engine)
across separate flows. The resolution:

- **`ctrl+e` stays the direct entry and its default state is byte-for-byte
  the old picker**: engine list (+ shell + mod panes), enter = fresh tab
  in this worktree. Existing muscle memory pays zero cost.
- **`tab` (in-dialog) toggles the destination** — new tab here ⇄ fork a
  child task worktree. `tab` is the natural "next option" key inside a
  dialog, is pane-passthrough (not a global chord) outside one, and the
  QuickTaskComposer already uses it for field cycling, so the vocabulary
  matches.
- **`ctrl+f` (in-dialog) toggles the context** — fresh ⇄ continue this
  conversation. `ctrl+f` ("fork") was `chat.fork.new`'s direct chord before
  #308 moved it to prefix-only, and it is STILL in
  `RESERVED_GLOBAL_CHORDS` (`keys-pure.ts`) — the embedded terminal
  swallows it rather than forwarding emacs forward-char to the engine CLI.
  Reusing it inside the dialog therefore collides with nothing: the PTY
  never saw it, no keymap row binds it directly, and dialog bindings sit
  above pane scope in the modal stack. The reservation stays so the byte
  doesn't change meaning with focus.
- **`ctrl+a` `c` and `ctrl+a` `f` survive as preset entries** into the same
  dialog — `c` pre-flips context to "continue" (this also resolves the
  former open call on `ctrl+a c`, now signed off), `f` pre-flips
  destination to "fork". One implementation, three doors; behavior on
  plain enter is unchanged from the old dedicated flows.
- **`ctrl+t` is untouched** — the zero-dialog fast path stays sacred.

The footer always shows both toggles' live state, so the dialog never
silently means something different from what it shows.

## The prefix

**2026-08-10 — the configured prefix first stroke is Rove-owned even inside
the embedded terminal.** This makes the command layer and content-scoped
prefix actions reachable without leaving the pane. The explicit cost of the
default is that the terminal no longer receives `ctrl+a` for shell
line-start; disabling the prefix or rebinding it releases the old key to the
PTY immediately. Unlike fixed global chords, this reservation follows live
user configuration. A sequence armed outside the terminal still cancels when
focus crosses the PTY boundary, so a pending pane command cannot leak into
the engine accidentally.

**2026-08-09 — `f1` is reserved out of terminal passthrough**
(`RESERVED_GLOBAL_CHORDS`), so F1 opens the help reference from inside the
embedded terminal too. It was the one F-row gap (f2–f5, f7 were already
reserved), the docs promise "F1 anywhere", and the status-bar hint advertises
F1 inside the terminal — all three lied while f1 passed through. No engine
CLI binds F1.

## Rail pages take digits, not letters

**2026-08-01.** Kanban, Automations, and GitHub Issues are one kind of thing
— "point the content pane at X" — and their order on the rail is the
mnemonic. Kanban moved off the `c` it shipped with for that reason.

Rail pages do NOT disable the prefix: they replace only the content pane, so
`ctrl+a` `2` switches from one to another and `ctrl+a` `1` goes back without
an `esc` first. Their own bare keys (`j`/`k`/`d`/`enter`) are gated on the
content pane holding focus, so they never collide with the sidebar's
identically-named chords.

**Superseded history.** 2026-07-29: the Kanban left the bare sidebar `c` it
originally shipped with — the sidebar's bare letters are per-task verbs (new,
archive, delete, rename), while the Kanban is a step-back-and-look surface,
so it belonged with the other whole-page views reached through the prefix
(`prefix+i` Inbox). Going global also meant it opened from any pane instead
of only under sidebar focus. It took `prefix+c` (cards) for two days, then
moved to `prefix+1` when the rail made it row 1 of a set.

## Focus navigation

**2026-07-25 — focus movement is a cursor, not a ring.** It clamps at both
ends (sidebar on the left, files on the right) instead of wrapping.
`prefix+h` from the sidebar and `prefix+l`/`F4` from files are no-ops.

**2026-07-17 — the relative chords are `prefix+h` (backward) and `prefix+l`
(forward), not j/k.** The three panes are laid out horizontally, so
left/right vim keys match the spatial direction.

**2026-07-14 — cross-pane navigation is relative and prefix-only.** `F4`
remains the direct forward-cycle alias. The former absolute `focus.numeric`
action and its `ctrl+h/j/k/l` / `prefix+h/j/k/l` chords were removed so those
Ctrl bytes reach the embedded engine. Existing `focus.numeric` YAML entries
are rejected as an unknown binding instead of being silently migrated to
different semantics.

## Task jump digits

**2026-07-29 — `ctrl+<digit>` jumps straight to a task, and is GLOBAL rather
than sidebar-scoped.** The whole value is switching tasks without leaving the
engine pane, so the digits are reserved out of terminal passthrough
(`RESERVED_GLOBAL_CHORDS`). The cost is the embedded shell's ctrl+digit
control bytes; the real escape and backspace keys are untouched.

**Each row prints the digit that jumps to it** (`panes/sidebar/jump-digits.ts`;
one list feeds the chord table, the handler, and the renderer). That is what
makes the feature usable rather than clever:

- `ctrl+1` does not exist. The legacy terminal protocol has no encoding for
  it (only ctrl+2…ctrl+8 map to C0 bytes; 1, 9 and 0 send nothing), verified
  on the owner's terminal. The first row prints, and answers to, `2`. Nobody
  computes an offset because the number is right there.
- Under the `recent` sort the list reorders as you switch, so the digits
  reorder with it. Reading them off the screen is the intended interaction:
  the digit is "where this task sits right now", not a permanent address. The
  task you are in sits at the top, so the digits read as distance from where
  you are.
- A row past the ninth prints no digit, and a chord with no row does nothing.
  A jump that silently lands somewhere else is worse than one that does
  nothing.

## The tree sidebar

**2026-08-01 — the tree never folds.** Every project and worktree always
shows everything under it — no twisties, no collapse state, no
Expand/Collapse menu entries. The tree is the map; hiding rows made it lie.

`sidebar.tree.open` (`l` / `space`) opens the row under the cursor, the same
thing `enter` does. On a tab row (the last level) that means entering the
tab's chat; the chord exists so the vim right-hand "go in" gesture works
without reaching for enter. `h` is unbound in the tree (there is no fold for
it to drive) and stays reserved. The chord replaced the withdrawn
`sidebar.tree.toggle` (`h`/`l`/`space`) proposal when the fold itself was
removed; the resolution is the owner's "no fold, `l` enters" directive, so no
further sign-off is pending.

The tree deliberately adds NO other chords. Two existing chords mean
something tree-shaped inside it:

- `/` (`sidebar.search.enter`) — the same search chord with a wider haystack:
  on top of a task's title + repo, a query also matches a worktree's branch
  and a tab's live title. Matches keep their ancestors so a hit is never
  orphaned from its project.
- `prefix+m` (`task.moveMode`) — the same global move mode, scope-aware
  since issue #43: `j`/`k` drag the cursor row at its **own level**. A tab
  row moves within its task's tab list (persisted in the tab snapshot), a
  task row moves within its repo group (`moveTask` partitions by repo). No
  new chord; every level stops at the edges (no wrap). A whole project moves
  from its header's menu (Move to top / up / down, `project.move`), since a
  project is not a row.

Right-click on any row opens that row's menu. The entries are exactly what
the row's own chords already do, so the menu never becomes a second place
where behavior is decided — the one exception is the project header, which
the cursor cannot reach at all.

## `ctrl+a` `p` is unbound: asking for a PR has no key and no button

**2026-12-28 — owner directive.** The owner never used it. The chord (`files.createPR`, `p` and `shift+p` behind the prefix, since 2026-07-18) left the registry together with the web's Create PR button; to open a pull request, ask the agent in the chat. `p` is free behind the prefix. An override that still names `files.createPR` shows the usual "unknown binding id" warning in Settings.

## Other placements

- **2026-08-25 — Settings → Engines: `space` toggles an engine on/off,
  approved.** Dialog-scoped, beside the existing `r` / `x` / `d` engine
  letters, so it can shadow nothing outside Settings. `space` because it is
  the checkbox gesture and the row's `[x]` column is a checkbox; `enter` was
  equally acceptable to the owner but stays the row's primary action (edit
  the launch command), which is what makes the toggle a separate key rather
  than a mode.
- **2026-10-06 — Scratch moves from an engine choice to a destination,
  owner-requested.** The dialog's existing `tab` toggle now cycles new tab
  here → fork → Scratch, so a Scratch task opens straight onto the picked
  engine instead of a bare shell the user has to type `omp` into (`shell`
  stays a pick there). No new chord; the engine row is back to engines,
  shell, and mod panes, so `ctrl+e`→`enter` is unchanged.
- **2026-08-16 — Scratch shell gets NO chord; entry is the ctrl+e dialog's
  tail.** The PROPOSED `prefix+t` (issue #33 PR-2) was rejected: an unproven
  gesture doesn't earn a chord — Scratch entry joins the unified
  new-conversation dialog (`chat.tab.chooseEngine`) as a choice instead,
  reusing the real dialog per the "no simplified stand-in dialogs" rule.
  Placement inside the dialog is also deliberate: LAST in the choice
  sequence, after shell and mod panes, with the default highlight and
  every existing choice's position untouched — `ctrl+e`→`enter` muscle
  memory must keep opening a fresh engine tab. Promotion to a direct or
  prefix chord (and forward in the sequence) waits on observed frequency.
- **2026-08-16 — the `[`/`]` archived-view cycle is retired, approved.**
  `sidebar.view` left with the Archived sidebar view (issue #33 PR-3): with
  one view there is nothing to cycle. The bracket pair returns to the free
  pool for the sidebar scope (`files.tab` keeps its own `[`/`]` in the files
  pane).
- **2026-07-27 — diff review letters** (`j/k`, `v`, `c`, `s`) are plain
  direct letters, diff-tab-scoped. They follow the same raw-binding precedent
  as the preview's `o` (system open), so they cannot shadow the composer,
  embedded terminals, or any other pane. The central table carries
  documentation-only rows (`diff.review.*`) so F1 and the legend list them.
- **2026-07-22 — splits are direct again**: `ctrl+\` (right) and `ctrl+=`
  (down). Their prefix strokes are dropped, same reasoning as the tab rows.
- **2026-11-26 — zen mode is gone; `prefix+z` shows or hides Files.** The
  binding id is now `workspace.filesToggle`; the chord and what it does are
  unchanged. The workspace's `Files` button is its mouse counterpart.
- **2026-07-17 — zen is prefix-only** (`prefix+z`); the old F6 direct chord
  is released to the shell.
- **2026-07-16 — move mode is `prefix+m`.**
- **2026-07-15 — the Inbox's `d`** (remove without navigating) is direct and
  dialog-scoped, because removal is a frequent, explicit cleanup action
  there; it cannot shadow input or embedded-terminal shortcuts outside the
  dialog.

## Mod chords

**2026-07-28 — Rove ships no default mod chords.** Every mod chord is
the user's own placement call, so the catalogue/help surfaces don't list
them. They register at the workspace-host level with the same open-page
gating as global rows; a chord that shadows a catalogue binding applies with
a warning. Fire path is a detached `rove mod pane open|action invoke` —
chord-fired actions have no terminal, so interactive pickers belong in panes.

## Discoverability surfaces

**2026-08-09** (terminal prefix reachability corrected 2026-08-10). Four
restrained surfaces teach the grammar. None re-implements the which-key map,
and all captions resolve through the live keymap
(`src/tui/lib/keyboard-hints.ts`), so a rebound chord shows its new key and
an unbound/disabled one drops out:

- **Status-bar micro-hint** — a permanent `{prefix} commands · F1 help ·
  [settings]` row in the workspace footer's right corner, including inside
  the embedded terminal. When no prefix action is reachable there, it falls
  back to the `ctrl+q` escape hatch; with a modal open, or the prefix
  disabled and help unbound, tokens drop until nothing renders. Every segment
  is mouse-activatable — clicking `commands` arms the REAL prefix (the guide
  accepts a keyboard second stroke), clicking the help caption opens F1, and
  the `[settings]` button opens Settings even while the terminal owns
  keyboard input, since mouse clicks never pass through.
- **Onboarding wizard "Keyboard basics" page** — one informational screen
  after the first-run questions (skippable with the wizard).
- **Settings** — General → "Keyboard hints" toggles the status-bar hint; Keybindings keeps a
  one-paragraph grammar summary with the live prefix/timeout values.

Hints are text-only on the ambient background (no opaque fill), so normal and
transparent themes both stay readable — pinned by
`test/tui-react/keyboard-overlay-theme.test.ts` and the `/harness` visual
journey `keyboard hints render and extinguish in the real OpenTUI`.

## Reopening a closed-down session (issue #90)

**2026-08-31 — `workspace.reopenSession` = plain `return`, workspace scope
(owner sign-off).** `ctrl+w` on a task's last tab now empties it, and the
pane left behind (`tui-react/workspace/empty-workspace-pane.tsx`) reads
"press ⏎ or ctrl+e to start one" — copy that shipped in #696 naming two keys
neither of which had a handler. Both live in `TerminalTabs`, and that
component is deliberately not mounted over an empty tab list.

A bare `return` is normally too cheap a key to spend at workspace scope. It
is safe here because the binding is registered BY that pane, which holds no
input, no tab strip and no terminal: while it is on screen there is nothing
else Enter could mean, and when it is not, the binding does not exist. The
alternative — rewording the copy down to `ctrl+e` only — was rejected: Enter
is what the sidebar already uses to open the row, and the pane is the same
gesture one pane over.

**2026-12-22 — the same key unarchives an archived session (PROPOSED).** The
pane shown for an archived session holds its conversation and no input, so
`workspace.reopenSession` there restores the session. Picking an archived
session in the command palette now only opens it. Waiting on owner sign-off.

`ctrl+e` (`chat.tab.chooseEngine`) is re-registered on the same pane. That is
not a second chord for one action; it is the existing chord staying
answerable in the one state where its usual owner is unmounted.

## Landing stays menu-only

Owner call, 2026-09-02.

**Landing got NO chord.** "Land into base branch" is a sidebar row-menu
entry that calls the same `orch.landTask` and confirm dialog as the
Worktrees page's `l`. Landing is rare, irreversible from the row's point of
view (the worktree goes with it), and too easy to fat-finger into a merge. Menu-only is the same sequencing
answer the two copies got: the capability exists now, and a
chord can be added later if reaching for the mouse turns out to be the
friction rather than the safety.

## `<prefix> w` closes the tab when there is no split

No chord was added or moved. `ctrl+w` and `<prefix> w` are one documented
gesture — "close the active split, otherwise the tab" — split across two
registry rows that are mutually gated so exactly one is live:
`workspace.split.close` while the active tab is split, `chat.tab.close`
otherwise.

Only the split row declared `prefixKeys: ["w"]`. On an unsplit tab the second
stroke therefore found no enabled prefix binding, and the dispatcher CONSUMES
a prefix miss on purpose (so a deliberate sequence can never type into a
terminal). The key was eaten, silently, while `KEYBINDINGS.md`, the row's own
F1 help text and its i18n twin all promised it closed the tab.

The fix gives `chat.tab.close` the same `prefixKeys: ["w"]` its twin already
had, so whichever row the gate leaves live owns BOTH strokes. Nothing new is
reachable that the direct chord did not already reach, and no other binding
loses a key. Its handler is wrapped in `prefixAction` for the same reason the
split row's is: the prefix HUD's clickable option resolves through `action`,
not `cmd`.

## REMOVED: `ctrl+a` `/` — terminal scrollback search (2026-11-06, owner's call)

The terminal scope once proposed a prefix-only `/` that opened a scrollback
search row. The owner removed it ("这个 search 不要，干扰了全局 search") rather
than approving it: in a terminal, the most-local scope won, so `ctrl+a` `/`
opened the scrollback row instead of the command palette and the palette was
unreachable from the surface where the prefix is used most. `ctrl+a` `/` now
always opens the palette (see "Command palette and help filter" below).

The feature is deleted in both the TUI and the web: the `terminal.search*`
rows, the query row, the match scanner and the web's xterm search addon. Nothing
else used them, and no chord is orphaned. A future terminal search needs a
different chord and a fresh sign-off.

## PROPOSED (not decided): `ctrl+a k` — Fix failing checks

Status: **proposed, awaiting owner sign-off.** Wired in the registry as
`files.fixChecks` with `prefixKeys: ["k"]` so it can be tried, and listed here
so the next agent does not read it as settled.

What it does: builds a prompt out of the failing CI job's log tail and sends it
into the task's engine. The settled
route is the sidebar row menu's "Fix failing checks", which needs no chord.

Why `k`, behind the prefix:

- It shadows nothing. `ctrl+a k` was unbound; the prefix table's letters in use
  are `c f h i l m n o p P w z ,` plus the digits.
- The bare `k` is the sidebar's cursor-up and the FileTree's, and the prefix
  never reaches a bare key, so neither loses anything.
- Nothing is added to the terminal pane's `TRAPPED_KEYS`, so the engine keeps
  every key it has today.

What the owner still has to decide: whether this deserves a chord at all (it is
a rare action — a red PR, once), and whether `k` is the letter or whether it
should live under a different one.

## PROPOSED (not decided): `ctrl+a u` — Sync with base

Status: **proposed, awaiting owner sign-off.** Same treatment as `ctrl+a k`.

What it does: `git merge <base>` in the row's worktree, the settled route being
the row menu's "Sync with base". Merge, not rebase, deliberately: the worktree
may have a live engine holding files open, and a rebase interrupted mid-turn is
not recoverable from a toast.

Why `u`, behind the prefix: it shadows nothing (`u` was unbound in the prefix
table), and it reads as "update this branch from its base". The bare `u` is not
a sidebar or files chord, so nothing is lost there either.

What the owner still has to decide: the letter, and whether an action that
mutates the worktree belongs behind a two-stroke sequence at all rather than
staying menu-only where it is harder to fire by accident.

## PROPOSED (not decided): `shift+D` — diff the whole worktree

Status: **proposed, awaiting owner sign-off.**

What it does: opens the whole worktree's combined diff (`git diff <base>...HEAD`
with pathspec `.`) in one read-only tab, from the Files pane. The per-directory
form needs no chord at all — it rides the existing `d` on a directory row.

Why `shift+D`, direct rather than behind the prefix: it shadows nothing in the Files
table, it is files-scoped so it cannot collide outside the pane, and it reads as
"the bigger `d`" sitting next to the `d` it generalises. Behind the prefix it
would be a two-stroke sequence for a read-only view, which is heavier than the
action.

What the owner still has to decide: whether a capital letter belongs in the
Files table at all — every other chord there is lowercase, so `D` is the first
shift-letter in that scope and sets a precedent for the rest. The feature does
not depend on the answer: the Changes tab carries a `[D] diff everything` chip
that opens the same tab with no chord, so removing the binding costs the chip's
label and nothing else.

## PROPOSED (not decided): `d` — retire a field note

**Scope:** the Field notes dialog only (project header right-click →
**Field notes**). Not a global chord, not reachable from any pane.

**Why a key at all.** The note store is not an archive: its newest 15 entries
are injected into every fresh session on the repo, so a note whose fact has
stopped being true keeps being handed to agents as if it still were. Before
this the dialog could only scroll and the CLI could only append — the sole
correction was hand-editing `~/.rove/notes.json`. `rove api note-delete`
covers the scripted half; this is the half a human reaches for while reading
the note that is wrong.

**Why `d`.** It matches the two other destructive row actions in the product
— `d` on a Kanban card and `d` on a Tasks row — so the gesture is already
learned. Both use the same danger confirm, which opens focused on **Cancel**,
so a reflex keypress cannot destroy a note.

**What it shadows:** nothing. This dialog binds only `↑↓`/`pageup`/`pagedown`
and inherits `esc` from the dialog provider; it has no text input, so `d` was
previously unclaimed here and fell through to the surface underneath. It is
bound only when the dialog is given a delete handler, so a mock or offline
host keeps the read-only reader it had.

**What the owner still has to decide:** whether a bare destructive letter
belongs inside a DIALOG at all — every existing `d` sits on a page or a pane
with a visible row cursor, and this is the first one inside a modal. The
feature does not depend on the answer: `rove api note-delete --repo PATH --id
N` does the same thing, so dropping the binding costs the dialog's cursor and
its footer hint, nothing else.

## PROPOSED (not decided): `ctrl+a` `r` — redraw the screen

**Scope:** global prefix sequence, reachable from every pane including inside
the embedded engine terminal (the prefix's first stroke never passes through).

**Why a key at all.** Some screen corruption is undetectable from inside the
process. Rove now forces a full repaint after every resize and focus-in on
Windows, which covers the ordinary cases — but a terminal can reflow without
changing the cell grid, a background image can bleed through a transparent
theme, and another program can write over the alternate screen. Before this
the only cure was quitting and relaunching.

**Why `r`.** The mnemonic ("redraw") on the only free second stroke that
carried it. `1`/`2`/`3`/`,`/`/`/`c`/`f`/`h`/`i`/`k`/`l`/`m`/`n`/`o`/`p`/`u`/
`w`/`z` were all taken; `r` was not.

**Why not a direct `ctrl+l`.** `ctrl+l` is the shell's and the engine's clear
chord, and inside the terminal pane that is exactly what a user means by it.
Claiming it Rove-wide would break the thing users press it for most.

**What it shadows:** nothing. The action is display-only — no task, tab, or
engine state changes — so a mis-press costs one frame.

**What the owner still has to decide:** whether a repair action deserves a
prefix slot at all, or whether the automatic repaint on resize is enough and
this should be a `rove` subcommand or nothing. The Windows fix does not depend
on the answer: dropping the row leaves the resize repaint and the focus
repaint intact.

**Shares the stroke with Refresh Rove (next section).** Both landed on `r`
independently, and both are display-or-process repair actions a user reaches
for when "Rove looks wrong". They never coexist: the redraw group is disabled
exactly while a refresh is available, so at any moment prefix+`r` has ONE
enabled binding (`keymap-dispatch` warns on two). Precedence goes to the
refresh because it relaunches the TUI, which repaints everything anyway.

## PROPOSED (not decided): `ctrl+a` `r` — Refresh Rove

**Why a key at all.** Rove ships several times a day, and the daemon is a
long-lived process that outlives an `npm i -g` — so "new binary, stale daemon"
is the ordinary result of updating, not an edge case. The amber DAEMON OUT OF
DATE banner already said so; what it could only do was ask the user to quit,
run `rove daemon restart`, and start Rove again. Every step of that is
something Rove can do itself, so the banner now names a chord instead of a
chore list.

**Why the prefix, not a direct chord.** It fires roughly once per upgrade, and
it tears down the visible UI on the way. Both put it squarely in the tier the
prefix exists for (docs/KEYBINDINGS.md: "everything less frequent"), and a
direct `ctrl+r` would collide with reverse-search inside every embedded engine
and shell terminal.

**Why `r`.** The only free prefix stroke that says the word. `p`/`P`, `k`, `u`,
`w`, `c`, `f`, `i`, `n`, `o`, `m`, `z`, `,`, `/` and `1`/`2`/`3` are taken.

**What it shadows:** nothing — `r` was an unclaimed second stroke. It is
registered only while a refresh is actually available (the two builds differ,
or a daemon announced a restart), so on a current Rove the chord is unbound and
the command guide does not advertise it.

**Consent.** One confirm before anything happens, focused on Cancel, naming the
thing users actually worry about: engine sessions live in the PTY host and are
not affected. There is no auto-refresh.

**What the owner still has to decide:** whether `r` is the right stroke, and
whether an availability-gated chord is acceptable at all — a binding that
appears and disappears is new in this keymap. The feature does not depend on
the answer: Settings → Dev → **Restart backend** performs the identical action,
so dropping the chord costs the banner its one-keypress affordance and nothing
else.

## Terminal copy: `ctrl+c`, `cmd+c`, `ctrl+shift+c`

**`cmd+c` is a fix, not a new chord.** macOS Command arrives over the kitty
keyboard protocol as `super` (modifier bit 8), never as `meta` (bit 32).
`matchKey` read only `meta`, so `super` was invisible to every layer: `cmd+c`
degraded to the bare chord `c`, matched the terminal passthrough table, and
typed a literal `c` into the session. The same hole made every other `cmd+…`
chord dead on macOS and made `cmd+v` type a literal `v`. Reading `super` as
`cmd+` restores the platform's own behaviour; the encoder now drops a
`super`-modified character instead of typing it, which is what closes the
whole class rather than the one key that was reported.

**`ctrl+c` selection-awareness is a fix too.** Copy-when-selected already
existed but was gated on `process.platform === "win32"`. The condition that
actually matters is "a selection exists": Rove draws the selection itself, so
no emulator on any OS knows to claim the chord first. Dropping the platform
gate is what fixes macOS and Linux interrupting the engine with text
highlighted. SIGINT stays reachable because copying clears the selection.

**`ctrl+shift+c` is PROPOSED and needs the owner's sign-off.** It is the
terminal-emulator convention for unconditional copy, and it is the only one of
the three that is genuinely new. It is only expressible on kitty-protocol
terminals — a legacy terminal reports no shift and sends the same C0 byte as
`ctrl+c` — so `matchKey` mints `ctrl+shift+<char>` as a higher-precedence
candidate ahead of the unshifted form for kitty-sourced events only, and every
legacy terminal keeps matching `ctrl+c` unchanged. If the owner would rather
not spend the chord, deleting it from `COPY_CHORDS`
(`tui/panes/terminal/keys-pure.ts`) removes it and nothing else regresses:
selection-aware `ctrl+c` and `cmd+c` both keep working.

## PROPOSED — `tab` in the change-engine picker (owner sign-off pending)

**What:** the change-engine picker (`engine-picker-dialog.tsx`) gained a
MODEL row — a free-text input with the engine's model list as suggestions.
`tab` hops focus between the engine list and that input; `↑↓` walk whichever
has focus, `←→` still step effort while the list has focus, and `enter`
commits from either (the input's own Enter routes to the same commit).

**Why `tab`:** it is the dialog-local field-walk key every other dialog in
this codebase already uses (the new-task dialog walks tabs → depth → engine
→ effort → model → … on `tab`), so it adds no new vocabulary — the picker
simply became a two-field dialog. No chord row in the keymap: the dialog is
modal and prints its own legend (`tab model`).

**What it shadows:** nothing — `tab` was unbound in this dialog. Registered
only while the engine under the cursor declares a model flag; for copilot
(and any engine without one) the row and the binding are both absent.

**Also new, but no new keys:** the new-task dialog's EFFORT and MODEL rows
ride the existing `tab` walk and `←→` chip stepping. The owner's call is only whether `tab` is the right hop inside the
picker, or whether the model input should instead sit behind a letter.

## Mods page keys (2026-10-19, PROPOSED)

The rail's Mods page (design/mod-process.md) takes page-local keys while the content
pane has focus, as Kanban and Routines do: `↑`/`↓` and `tab`/`shift+tab` move
between mod buttons, `enter` presses the focused one, `esc`/`q`/`ctrl+c`
leave (the shared `pageCloseBindings`). While a mod field has focus, `q`
and `enter` belong to the field (typing, submit) and only movement and `esc`
stay page keys. No global chord opens the page; it is
reached from its rail row. Awaiting owner sign-off on the page keys and on
whether the page earns a prefix chord next to `ctrl+a` `1`–`3`.

## Adding or moving a chord

Get owner sign-off on direct versus prefix placement, the selected key, and
any engine/terminal shortcut it may shadow. Then:

1. Add or change the stable binding row in `keys/keybindings-*.ts`.
2. Register its handler at the narrowest correct focused surface.
3. Check conflicts across direct and prefix forms.
4. Update F1 localization, focused tests, and
   [`../KEYBINDINGS.md`](../KEYBINDINGS.md) when the default vocabulary
   changes.
5. Verify terminal passthrough for unclaimed keys.
6. Record the resolution and its reasoning in this file.

## Command palette and help filter (2026-10-12, approved)

The owner approved `ctrl+a /` for the palette and `/` inside F1 help in the
combined #1242/#1240 scope. The prefix reaches the palette from an engine
terminal without claiming a typing key. Prefix `/` was unused; sidebar `/`
remains scoped task search. Help and palette share the action names and matcher.
The palette invokes typed live commands, preserving scope and confirmation gates.

Scope widened (2026-11-05, owner's call, no chord change): the web palette also
lists tasks by title and conversation hits (`sessions.search`) under the commands.
The TUI palette follows the same day (no chord change): its standalone Search
rail page is gone. That page had no chord, so no binding is orphaned.

## Second conversations open a child task (2026-10-22, approved)

The owner approved keeping `ctrl+t`, `ctrl+e` and `ctrl+a c` on their keys
while changing what they open. A task is now one conversation, so each of
these opens a shared child task under the current one instead of a second
engine tab (see [`child-sessions.md`](./child-sessions.md)). Keys stay put so
muscle memory survives the model change. The child-task fold has no chord: it
is reached through the row menu, like other row actions.

## `d` on a project's main row ends its conversation (2026-10-25, owner directive)

`d` keeps its key and its "destructive action on this row" meaning, but on a
project's main row it no longer removes the project from the list. It ends the
row's conversation and closes its tabs; the project, repo, branches and
worktrees stay. A main with child tasks asks whether to keep or delete them
too, like any task. Remove project is menu-only, on the project header
(`forgetProject` carries no chord).

Superseded 2026-11-16: a project has no main row. `d` on a session in the
project's checkout deletes it like any directory row.

## DECLINED: `a` in the web preview asks in chat (2026-10-31)

The web preview's "ask in chat" types the selected lines into the task's engine
prompt as `@path (lines a-b) `. `a` was proposed for it; the owner declined a
chord. It is a bubble that appears beside a selection (`v`, Shift+click or a
mouse drag) and nothing else.

## `ctrl+a q` focuses the sidebar (2026-11-10, approved)

A user asked for a way out of a pane that stays inside the prefix layer. The
owner approved `ctrl+a` `q` as the prefix twin of `ctrl+q`: it focuses the
sidebar and nothing else. `ctrl+q` keeps its key and its two-stage quit. From
the sidebar, `q` still quits with a confirm, so `ctrl+a q q` reaches the quit
dialog without a new way to close Rove by accident.

## Settings → Keybindings edits bindings in place (2026-11-10, approved)

The owner asked to change every binding from Settings instead of editing the
YAML by hand, and approved three keys for the Keybindings section: `enter`
records a new key for the focused binding, `backspace` restores its default,
`x` unbinds it. They are live only on a binding row of that section. `x`
already resets the focused engine in Settings → Engines; the two never share a
row. While a recording waits, every key goes to it, so `esc` cancels the
recording instead of closing Settings.

## Diff review keys and the prefix key are rebindable (2026-11-10, owner directive)

The owner asked why some bindings could not be changed in Settings. The six
diff review keys (`j`/`k`, `v`, `c`, `x`, `s`, `r`) were registered as literal
keys; they now go through the keymap with the same defaults, so no chord
moves. They keep bare letters although they sit in the workspace scope: they
are live only in a focused, read-only diff tab, where nothing is typed. The
prefix key itself gets a row in Settings → Keybindings (`prefix.key` in the
YAML). The separate "Create keybindings.yaml" row is gone: the first saved
change writes the file.

## Shift-click adds a repo in the web project picker (2026-11-13, owner directive)

The owner asked for the New session project picker to stay single-pick by
default and take a second repo with Shift held. Shift-click and Shift+Enter
now add a repo for a multi-repo task; ⌘/Ctrl-click and ⌘/Ctrl+Enter keep
working, and the hint under the list names Shift only.

## Placement notes moved out of the keymap table (2026-12-01)

These sat as comments beside the rows in `packages/rove-client/src/keys/` until [ADR 0004](../adr/0004-comment-free-paths.md) made that package comment-free. Each is the reason a row has the chord it has, where no section above already says it.

- **Modifiers on macOS.** `ctrl+X` always works and is the primary chord. `alt+X` is never the only path: Raycast, Karabiner and Alfred often take Option+digit first. `cmd+X` reaches Rove only from a terminal that forwards it (Kitty, iTerm2 "Send Modifier Keys", a Ghostty `keybind`), so it is registered beside a `ctrl+X` twin.
- **`focus.next` is `f4`, not `tab` or `shift+tab`.** The cycle lands on the terminal, which needs `tab` for completion; `shift+tab` is Claude's plan-mode chord. `f4` is in `RESERVED_GLOBAL_CHORDS`, so it fires from inside the terminal.
- **`attention.next` is `f7`, not `ctrl+g`.** `ctrl+g` is the engine's edit-abort; reserving it took it away from Claude.
- **`task.new` is sidebar-only `n` plus a prefix stroke, not `ctrl+n`.** `ctrl+n` is readline's next-history in the embedded terminals.
- **`chat.tab.rename` is `f2`**, the rename key across operating systems and IDEs; `ctrl+r` is the engine's history search. While split, `f2` renames the active leaf.
- **`chat.tab.chooseEngine` is `ctrl+e`** ("engine"). `ctrl+shift+t` is not available: terminals drop shift on letters, so it equals `ctrl+t`. Removed 2026-12-03; see "`ctrl+e` is unbound" below.
- **Tab cycling is `ctrl+]` / `ctrl+[`**, like the `[`/`]` pairs in the sidebar and Files. `ctrl+tab` stays unbound; too many programs take it.
- **`workspace.split.focus-next` is `f3`.** Every useful `ctrl+letter` is passed to the engine or taken, and the F-row already carries tab actions.
- **`ctrl+\` and `ctrl+=` need the kitty protocol.** A legacy terminal cannot encode `ctrl+=`, and `ctrl+\` is SIGQUIT there. `ctrl+1` and `ctrl+9` need it too: legacy encodes only `ctrl+2` to `ctrl+8`.
- **Shifted letters are written `shift+m`, never checked in the handler.** An `evt.shift` test inside a handler makes the id impossible to rebind, and a bare `"D"` never matches because `matchKey` produces `shift+d`.
- **`w` and `e` stay free in the sidebar.** `keymap-slot-parity.test.ts` uses them to test `sidebar.nav` overrides.
- **`app.quit` has two slots:** slot 0 is the sidebar's quit confirm, slot 1 the second `ctrl+q` of the two-stage detach. An override with one chord keeps the confirm and loses the two-stage exit.
- **Rows that do not exist on purpose.** No composer rows (send, newline, interrupt): the workspace is the engine's own CLI, and its keys are the engine's. No Dialog rows: each dialog prints its own chords, and F1 cannot open over one. No row for the terminal's bare-key passthrough: it forwards what is typed and is not a shortcut.

## Kanban status moves have no board chord (2026-12-01)

Moved out of comments in `packages/rove/src/bundled-mods/kanban/` under [ADR 0004](../adr/0004-comment-free-paths.md).

- **Status changes live in `IssueDetailDialog` and the right-click card menu (`useKanbanCardMenu`), with no board chord on purpose.** Board keys only steer (`h`/`j`/`k`/`l`, arrows), open (`enter`), create (`n`), refresh (`r`), and delete (`d`). Putting status in the drawer reuses its existing `tab` + `←`/`→` cycle and keeps the right-click menu verb chord-free instead of introducing a new board chord.

## Dialog, composer, and preview chord placements (2026-12-01)

Moved out of comments in `packages/rove/src/tui-react/{component,ops}/` under [ADR 0004](../adr/0004-comment-free-paths.md).

- **`ctrl+v` in `quickTaskBindings` (`quick-task-bindings.ts`) is field-independent.** Text paste arrives as a bracketed `PasteEvent`, so raw `ctrl+v` steals nothing from text inputs and is the only route to paste a clipboard image or copied file.
- **`ctrl+a` in the New task page (`new-task-dialog/view-model.ts`) selects all only on the Adopt tab.** On every other tab it falls through to the focused input as line-home. `ctrl+[` and `ctrl+]` switch tabs with no `RoveKeymap` row because the page prints `MODE  ctrl+[ ]` itself.
- **In `RunAgainDialog` (`run-again-dialog.tsx`), `up`/`down` scroll the brief while `left`/`right` move between buttons.** Splitting axes keeps neither navigation pair from shadowing the other.
- **`o` in `PreviewScreen` (`ops/preview.tsx`) registers only while the binary card is shown for a local worktree.** Keeping it scoped prevents shadowing when viewing text diffs or remote tasks where no local file exists to open.

## Sidebar pin and rail fold (2026-12-01)

Moved out of comments in `packages/rove/src/tui-react/panes/sidebar/` under [ADR 0004](../adr/0004-comment-free-paths.md).

- **`sidebar.pin` is `shift+p` only.** Bare `p` is left unbound so a mistype in the sidebar cannot churn a task's pin state.
- **`CollapseButton` (folding the task rail) is mouse-only.** No keyboard chord is bound without owner sign-off, and folding moves focus off the sidebar because unmounting the tree leaves no chord to unfold it.

## Command replaces ctrl in Rove Desktop on macOS (2026-12-03, owner directive)

- **Every direct `ctrl+<key>` default becomes `cmd+<key>` in the macOS desktop app.** That includes in-pane chords (tab, split, scrollback) and dialog chords (`ctrl+s`, `ctrl+f`, `ctrl+e`, `ctrl+[ ]`, `ctrl+a` select-all). The TUI, the browser and the desktop app on Linux and Windows keep ctrl; a browser keeps Command+W/T for itself. `applyMacDesktopKeymap` (`packages/rove-client/src/keys/mac-desktop-keys.ts`) rewrites the defaults once in rove-web, before user overrides apply, so a `keybindings.yaml` row still wins.
- **`ctrl+c` stays.** It is the engine interrupt and the copy-aware chord; `cmd+c` already copies.
- **The prefix stays `ctrl+a`.** It is not a direct chord.
- **`ctrl+q` is removed, with no replacement.** `focus.sidebar` keeps its prefix stroke; `app.quit` keeps `q`. Command+Q is the macOS Quit. Owner: GUI keyboard-only behavior can be retired gradually.
- **`cmd+k` opens search (`palette.open`).** The prefix `/` still works.
- **`cmd+=` is split down, so the View menu's zoom items lose their accelerators** on macOS. The items stay and still zoom from the menu.
- **`cmd+w` closes the active split, else the tab.** File → Close Window moves to `cmd+shift+w`.
- **Holding Command opens the direct-shortcut guide** in place of holding Ctrl, and copy saying `ctrl` reads `cmd` (except `ctrl+c`, `ctrl+v` and `ctrl+q`).
- **Only a desktop build that reports `roveDesktop.platform` opts in.** An older build still binds Command+W and Command+= in its menu, so the web keeps ctrl there.

## New conversation opens the New session page (2026-12-03, owner directive)

- **The new-conversation picker is gone.** `ctrl+t` (`chat.tab.new`), `ctrl+e` (`chat.tab.chooseEngine`), the row menu's **New conversation**, the empty pane's `ctrl+e` and the engine-exit banner's **Another engine** all open the New session page, where folder, No folder (Scratch) and engine are chosen. In Rove Desktop on macOS the chords are `cmd+t` and `cmd+e`. Keys are unchanged; only what they open moved.
- **"Child session sharing this directory" is no longer a destination of that page or a chord.** Superseded in part below: the row menu still opens one.
- **`ctrl+a c` and `ctrl+a f` keep their keys and jobs.** `ctrl+a c` opens a small engine chooser and continues this chat; `ctrl+a f` goes straight to the fork composer. The picker's `ctrl+f` context toggle and `tab` destination cycle went with it.

## `ctrl+e` is unbound (2026-12-03, owner directive)

- **`chat.tab.chooseEngine` is removed.** With the picker gone it only duplicated `ctrl+t`, so `ctrl+t` (`cmd+t` in Rove Desktop on macOS) is the one chord for the New session page, in the TUI, the web and the empty pane. The row menu's **New conversation** stays.
- **`ctrl+e` reaches the embedded terminal again** (readline's end-of-line); it is no longer a reserved chord. The New session page's own `ctrl+e` engine cycle is a dialog key and is unchanged.

## The row menu starts a child session; one chord for New session (2026-12-04, owner directive)

- **The row menu's entry is labelled New session and opens a child session in the row's directory again**, in the TUI and the web. Removing the picker had pointed it at the New session page, which left no way to start a child session. It has no chord: the owner opens child sessions from the menu.
- **`ctrl+t` (`cmd+t` in Rove Desktop on macOS) means New session everywhere.** In the web it no longer needs a selected session or workspace focus, and on another machine's session in the TUI it opens the page instead of a remote engine tab.
- **`ctrl+a` `t` joins `ctrl+a` `n` for New session**, so the prefix and the direct chord share a letter.
- **In Rove Desktop on macOS, `cmd+k` and `cmd+t` answer while a text field has focus.** The rule that typing blocks direct chords protects `ctrl` editing keys; a Command chord types nothing. Chords scoped to a pane (`cmd+w`, tab switching) still wait for focus outside the field.
- **Enter on a web session with no tabs starts its engine**, as the TUI's empty pane does, instead of opening the New session page.

## Rove Desktop on macOS gets `cmd+,`, `cmd+n` and its actions in the menu bar (2026-12-04, owner directive)

The owner asked for the desktop app to work the way a Mac app does wherever Rove still made you use the terminal way. In Rove Desktop on macOS only:

- `cmd+,` opens Settings. `ctrl+a ,` still does.
- `cmd+n` opens New session. `ctrl+a n` and `ctrl+a t` still do.
- The menu bar lists Rove's actions with the key each one has now: Settings… in the app menu; New Session, New Session Here and Close Tab in File; Search Commands…, Show or Hide Files and the splits in View; Inbox, Routines and Next Session That Needs You in Go; Show Previous Tab and Show Next Tab in Window; Keyboard Shortcuts in Help. Rebinding a key in Settings changes the key the menu shows.

A key press still goes to the page first, so recording a key and the keys dialogs use work as before. Nothing changes in the terminal, in a browser, or on Windows and Linux, where the menu lists the same actions with their own keys.

## Rove Desktop on macOS: Mac keys for everything that had none (2026-12-04, owner directive)

The owner asked for every remaining terminal-style operation in the desktop app to work the Mac way. In Rove Desktop on macOS only, each of these is added and the old key keeps working unless noted:

- **Splits are `cmd+d` (right) and `cmd+shift+d` (down)**, as in iTerm and Ghostty. `cmd+\` still splits right. **`cmd+=` no longer splits down**: it goes back to the system's zoom with `cmd+plus`, `cmd+-` and `cmd+0`. This reverses the 2026-12-03 choice of `cmd+=` for the split.
- **Function keys get Mac keys**, because a Mac laptop needs fn for them: `cmd+/` help (F1), `cmd+shift+i` rename tab or split (F2, after Terminal's Edit Title), `cmd+alt+down` next split (F3), `cmd+alt+right` / `cmd+alt+left` next / previous pane (F4), `cmd+alt+r` reset terminal (F5, after Terminal's Reset), `cmd+j` next session that needs you (F7).
- **`ctrl+tab` / `ctrl+shift+tab` switch tabs**, next to `cmd+]` / `cmd+[`.
- **`cmd+f` searches sessions from any pane**; `/` in the sidebar stays. **`cmd+backspace` removes the session under the sidebar cursor**; `d` stays.
- **Shift with Command and a letter is a chord in the web client**, for the two built-in keys above. Settings still cannot record one: `keybindings.yaml` rejects it because a terminal cannot tell it from the unshifted key.
- **Open folder… uses the system folder panel**, and a folder dropped on the window or the Dock icon opens New session in it.


## `/` searches the web diff (2026-12-04, PROPOSED)

- **`/` with the web diff view focused moves the cursor into its search field**, as `/` already searches the Files pane and Settings. It is scoped to the focused diff view, so it never reaches a terminal or a global chord.
- **In the field, `enter` / `shift+enter` go to the next / previous match and `esc` clears the search and returns focus to the diff.** These keys stay inside the text field.
- Waiting on owner sign-off.

## SnapShot: both Shift keys capture a window, from any app (2026-12-06, owner decision)

- **Pressing the left and right Shift together captures the frontmost window into Rove**, in Rove Desktop on macOS only, when SnapShot is turned on in Settings (off by default). The owner picked this over a double-tap of Shift (clashes with JetBrains' Search Everywhere) and a `ctrl+alt+cmd` chord.
- **Settings can switch the pair to Control, Option or Command**; no other chord can be recorded.
- **Typing never triggers it**: a pair held while other keys went down, as when rolling Shifts over capitals, is ignored.

## iOS native composer (2026-12-11, PROPOSED)

The owner chose Return to send committed text. Shift+Return on a hardware keyboard inserts a line break, matching the web composer and the existing ↵ button.

## 2026-12-12 · Web handoff draft · PROPOSED

Use the same Return behavior as the message composer. Enter sends a ready draft or opens the destination picker when no engine is ready. Shift+Enter inserts a newline. Confirming an IME candidate leaves the draft open.

## `/` filters the Routines page (2026-12-15, PROPOSED)

- **`/` on the Routines page opens a filter field**, as `/` already filters the sidebar, Files, Settings and `F1` help. It matches each typed word against a routine's name, workspace, trigger and engine.
- **While typing, `↑`/`↓` move through the matches, `enter` keeps the filter and returns to the list keys, and `esc` clears it.** With a kept filter, `esc` clears it first and a second `esc` closes the page; `q` still closes at once.
- Waiting on owner sign-off.

## Open a file and search text on the web (2026-12-23, PROPOSED)

- **`ctrl+a` `g` opens a file by name** ("go to"), and **`ctrl+a` `shift+f` searches text in files**. `f` alone stays Fork. `s` was left free for the queue proposal of 2026-12-22.
- **Rove Desktop on macOS adds `cmd+p` and `cmd+shift+f`**, the keys most editors use. A browser keeps `cmd+p` for printing, so there it stays with the browser.
- Both work with a session selected and only in the web client and Rove Desktop, so the TUI's Settings does not list them. The TUI's Files pane already searches names and text with `/`.
- **`/` with the web Files pane focused moves to its search box**, as it does in the TUI. `esc` clears the search, and a second `esc` returns to the file list.
- Waiting on owner sign-off.

## Text editor keys in project docs (2026-12-23, PROPOSED)

- **`ctrl+s` (`cmd+s` on macOS) saves the open document at once**, instead of opening the browser's Save dialog. Text also saves by itself after a pause.
- **`ctrl+f` (`cmd+f`) opens find and replace inside the editor, `esc` closes it**, and `tab` / `shift+tab` indent. These are the editor library's own keys and work only while the editor has focus.
- Waiting on owner sign-off.

## Formatted editing in project docs (2026-12-23, PROPOSED)

- **`/` at the start of a line or after a space opens an insert menu** in the document, with `↑` / `↓`, `enter` or `tab`, and `esc`. It stays closed while an input method is composing.
- **The usual text keys work in the document**: `ctrl+b`, `ctrl+i`, `ctrl+e`, `ctrl+shift+s`, `ctrl+alt+0`…`6`, `ctrl+shift+7` / `8` / `b`, `ctrl+alt+c`, undo and redo, with `cmd` on macOS. They are the editor library's defaults and work only while the document has focus. `ctrl+f` finds, `ctrl+s` saves.
- **`enter` in a table goes to the cell below and adds a row at the end**, and `ctrl+enter` leaves a code block.
- Waiting on owner sign-off.

## Model and effort fields in the terminal's engine pickers (2026-12-24, PROPOSED)

- **`tab` / `shift+tab` also stop at Model and Effort** in Fork, Continue in another engine and the Kanban issue dialog, right after the engine. `↑` / `↓` or typing picks a model, `←` / `→` (or `h` / `l`) the effort, as New session already does.
- In Continue, `tab` used to switch between the engine row and the handoff text only. The text is still the first stop after the engine.
- No new global key: `v` and `ctrl+e` are unchanged.
- Waiting on owner sign-off.

## `esc` skips a question card in chat (2026-12-25, PROPOSED)

- **`esc` skips the question above the message box** when the message box is empty or focus is on the card, and no menu or dialog is open. It picks no option, and Undo stays for a few seconds.
- One press does one thing: with a question open the running turn goes on, and only the next `esc` stops it. Holding the key counts as one press.
- Permission cards and space button cards are never skipped by `esc`. In the Inbox `esc` still folds the open row, and the card's × skips it there.
- The TUI gets no key: its question dialog has a Skip row under the options.
- Withdrawn 2027-01-01, see the next section.

## `esc` only leaves a question card in chat (2027-01-01, PROPOSED)

- **`esc` no longer skips a question.** One stray press answered it, and a skip counts as an answer. Only the card's × skips now.
- With a question open, `esc` on the card or in the empty message box takes the focus off it and does nothing else: the question stays and the running turn goes on. The stop button stops the turn.
- With no question open, `esc` in an empty message box stops the running turn as before, also at a permission card.
- The Inbox is unchanged: `esc` folds the open row, and the card's × skips it there.
- Waiting on owner sign-off.

## `alt+enter` stops the turn and sends in chat (2026-12-26, PROPOSED)

- **`alt+enter` (`⌥ Enter` on macOS) in a chat's message box sends the message and stops the running turn, so it is read at once.** Asked for by the owner on 2026-12-26. It does what **Send now** on a waiting message does, without waiting for the row.
- With nothing running it is a plain send. With a question or permission card open it sends as `enter` does and stops nothing. With the `@` or `/` menu open it picks, as `enter` does.
- `enter` and `cmd+enter` / `ctrl+enter` keep their meaning. The box under a terminal view and group chats do not take it.

## `shift+↑` / `shift+↓` change the reasoning effort (2026-12-28, PROPOSED)

- **In an empty web message box, `shift+↑` raises the reasoning effort and `shift+↓` lowers it** (`chat.effort.up` / `chat.effort.down`, rebindable). Asked for by the owner on 2026-12-28. The menu does not open and the levels do not wrap.
- With text in the box they keep their meaning, selecting text. An engine with no effort levels takes no key.
- An effort left at the engine's default steps as if it were `medium`, because Rove cannot read what the default is.
- The TUI and phones get no key.
- Waiting on owner sign-off.

## Folding and several cursors in the web code editor (2027-01-01, PROPOSED)

- **CodeMirror's own keys, on in a file opened from Files:** `ctrl+shift+[` / `ctrl+shift+]` fold and unfold the block at the cursor (`cmd+option+[` / `]` on macOS), `ctrl+alt+[` / `]` fold and unfold all.
- `ctrl+d` (`cmd+d`) also selects the next place with the same text, and `ctrl`-click (`cmd`-click) adds a cursor.
- They work only while the code editor has the keyboard. Nothing else moves.
- Waiting on owner sign-off.
