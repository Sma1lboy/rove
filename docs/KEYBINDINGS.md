# Keybindings

**Press `F1` inside Rove** for the live, localized keymap, including your own
overrides. This page is the stable vocabulary and behavior reference.

## How keys work

Two things decide what a key does:

- **Where.** A key is either Rove-wide, or owned by the focused pane.
- **How.** One press, or the prefix followed by a second key.

Which gives you three patterns:

| Pattern | Example | Used for |
|---|---|---|
| Bare letter | `n`, `d`, `r` | Actions in the focused pane |
| One press | `ctrl+t`, `ctrl+w` | Frequent Rove-wide actions |
| Prefix sequence | `ctrl+a` then `i` | Everything less frequent |

Inside the embedded engine terminal, unclaimed keys go straight to the engine;
Rove only reserves its explicit chords. The prefix still works there, so
the command menu is reachable from every pane. Press `ctrl+q` to leave the
terminal without opening it.

Tap the configured prefix once to open the command layer. By default, Rove
opens the complete command guide and also shows shortcuts beside clickable
controls already on screen, such as **New session**, **Inbox**, **Kanban**,
**Routines**, and **Settings**. In **Settings →
Keybindings → Prefix tap**, choose **Complete guide only** to hide the on-screen
badges while keeping the guide.

Both the badges and guide read the live keymap. A rebound prefix or action
changes immediately, and an unbound or currently unreachable action is not
advertised. Clicking a guide row rechecks the current pane and modal scope
before it runs. The setting changes only whether the pending command layer also
marks controls in place. Both choices use the same prefix, second stroke,
timeout, pane scope, and cancellation rules.

## Rove Desktop on macOS

In the desktop app on a Mac, every one-press `ctrl+<key>` chord on this page is
`cmd+<key>` instead: `cmd+t`, `cmd+w`, `cmd+]` / `cmd+[`,
`cmd+1`…`cmd+9`, `cmd+\`, `cmd+=`, `cmd+pageup` / `cmd+pagedown`, and the same
modifier in dialogs (`cmd+s`, `cmd+f`, `cmd+a`). `cmd+k` opens search, `cmd+,`
opens Settings and `cmd+n` opens New session. These three and `cmd+t` also work
while the cursor is in a text field. The menu bar lists these actions with the key each
one has now, so a key you change in Settings changes there too. These are
unchanged:

- The prefix stays `ctrl+a`, and every prefix sequence works as before.
- `ctrl+c` still interrupts the engine or copies a selection; `cmd+c` copies.
- `ctrl+q` does nothing in the desktop app. `cmd+q` quits it.
- **Close Window** moves to `cmd+shift+w`. The View menu's zoom items have no
  shortcut, so `cmd+=` stays a split.

Keys you record in Settings follow the same rule. `keybindings.yaml` is shared
by the desktop app, the web and the terminal, so a one-press key recorded with
Command in the desktop app is saved as `ctrl+<key>`: the desktop app shows and
answers to `cmd+<key>`, everything else to `ctrl+<key>`. A `ctrl+<key>` you
recorded elsewhere becomes `cmd+<key>` in the desktop app. The prefix key and
the key after it are saved as pressed.

Hold Command instead of Ctrl to open the direct-shortcut guide. A ctrl chord
Rove no longer claims on macOS goes to the embedded terminal, so readline's
`ctrl+w` works there (`ctrl+e` is unbound on all platforms and reaches the
embedded terminal everywhere; it stays a dialog key only on the New session
page). The terminal TUI, the browser, and the desktop app on Linux and Windows
keep the ctrl chords.

## Search actions

Open the command palette with `ctrl+a /`. Type a human-readable action name
or chord, use ↑/↓ to select, and Enter to run. Escape cancels. It lists typed
commands available in the current pane; scope checks still apply when you run
one. The same input also lists matching tasks by title and,
from two characters, what was said in any task's conversations (Enter opens that
task on the tab that said it), in the TUI and the web client. Event-dependent navigation bindings remain in help as references.

Inside `F1` help, press `/` to filter the same keymap by name or chord. Clear
the input to restore all sections. Both searches use case-insensitive fuzzy
matching. The sidebar's bare `/` still searches tasks.

## The prefix

The default first stroke is `ctrl+a`. Tap it, then press one more key within
5 seconds. A complete on-screen command map appears after a short pause and
shows only actions that can run right now.

| Sequence | Action |
|---|---|
| `ctrl+a` `/` | Command palette: search commands (see their chords, run one), tasks by title, and what was said in any conversation |
| `ctrl+a` `f` | Fork a child task: the quick-session composer on a new managed worktree, branched off this Task's branch. Its ATTEMPTS row fans one prompt out to a round of up to 5 |
| `ctrl+a` `c` | Continue this chat: pick an engine, and the conversation carries on in a new child task sharing the same Task directory |
| `ctrl+a` `i` | Open the Inbox |
| `ctrl+a` `tab` | Back to the task you were on before this one; press again to return (**proposed — awaiting owner sign-off**) |
| `ctrl+a` `h` / `l` | Move focus left / right across panes |
| `ctrl+a` `o` | Open the Task directory in your editor |
| `ctrl+a` `m` | Reorder sidebar rows (scope-aware: tab / task / project) |
| `ctrl+a` `n` / `t` | New session |
| `ctrl+a` `q` | Focus the sidebar — the prefix twin of `ctrl+q`; `q` there quits with a confirm |
| `ctrl+a` `w` | Close the active split, otherwise the tab — the prefix twin of `ctrl+w` |
| `ctrl+a` `1` / `2` / `3` | Kanban / Routines / Issues (Kanban and Issues while their first-party mods are installed) |
| `ctrl+a` `z` | Show or hide the Files pane |
| `ctrl+a` `,` | Open Settings |
| `ctrl+a` `p` (`P` is the same key) | Create a PR — for the active task, or for the row under the cursor while the sidebar has focus ([the focus rule](#sidebar-and-files)) |
| `ctrl+a` `k` | Pull the failing PR checks' logs into the task's engine (**proposed — awaiting owner sign-off**) |
| `ctrl+a` `u` | Merge the base branch into the task's worktree (**proposed — awaiting owner sign-off**) |
| `ctrl+a` `r` | Redraw the screen — erase and fully repaint. While the DAEMON OUT OF DATE banner is up it instead refreshes Rove onto the installed build: restarts the daemon and relaunches the TUI, after a confirm (**proposed — awaiting owner sign-off**) |

`ctrl+a` `c` picks an engine first. Claude and Codex can fork their own
conversations natively. Copilot and Kimi use a transcript handoff even for a
same-engine continuation; a built-in source can also hand off to a different
built-in or custom target. A custom source has no readable transcript, so its
continuation is refused. See [Engines](./ENGINES.md#resuming-and-forking).

`ctrl+a` `r` is the escape hatch for a screen that has gone wrong: it erases
the display and repaints every cell, so leftover glyphs from a terminal that
reflowed, a resize Rove did not see, or another program writing over Rove all
clear in one frame. It touches nothing but pixels — no task, tab, or engine
state changes — so it is always safe to press. Rove already repaints itself
after a resize, so reach for this only when something slipped past that.

The same stroke changes meaning while the two builds differ (the amber DAEMON
OUT OF DATE banner): then `ctrl+a` `r` refreshes Rove onto the installed build
— it stops the daemon and relaunches the TUI, after one confirm — and the
redraw is not bound. Engine sessions live in the PTY host and survive the
relaunch; the tabs reattach to the same sessions. On a current Rove the
refresh is absent from the keymap and the command guide, and `r` redraws.

The sequence cancels on timeout, `esc`, an invalid second key, focus moving
into or out of an embedded terminal, a dialog opening, or a keybindings reload.
Moving focus between other panes does not cancel it.

## Hold ctrl to reveal follow-up keys

Hold either Ctrl key for at least 400 ms to open a guide to the keys you can
press next. The guide includes each available direct `ctrl+<key>` shortcut and
the current prefix entry. Each row omits the `ctrl+` prefix because Ctrl is
already held. Bare keys, F-row keys, multi-modifier chords, and individual
prefix commands stay out of this guide. The current Binding Stack determines
the rows, so changing focus or opening a page or dialog narrows the list to the
shortcuts that work there.

The guide also opens while an embedded engine terminal has focus. It does not
take ownership of the next key. Releasing Ctrl or pressing any other key closes
the guide, and that other key continues through normal shortcut or terminal
dispatch.

This guide needs a terminal that reports modifier press and release events
through the kitty keyboard protocol. Unsupported terminals ignore Rove's
request, so the guide stays unavailable and existing typing and shortcuts keep
their old behavior. See
[Troubleshooting](./TROUBLESHOOTING.md#holding-ctrl-does-not-open-the-direct-shortcut-guide)
for terminal support.

## One-press keys

| Key | Action |
|---|---|
| `F1` | The live keymap; works from every pane, including inside the terminal (not while a dialog or a full-page view — Settings / Worktrees / Update — is open) |
| `ctrl+q` | Focus the sidebar; pressed again there, quit immediately (`q` in the sidebar quits with a confirm) |
| `ctrl+t` | New session: opens the New session page on this Task's project (No folder for a Scratch task), where you pick the folder, engine or shell |
| `ctrl+w` | Close the active split, otherwise the tab — closing the last tab leaves the task open with no session |
| `enter` | Reopen a session in a task whose tabs are all closed (only while that empty pane is showing; `ctrl+t` opens the New session page there) |
| `ctrl+[` / `ctrl+]` | Previous / next tab (`ctrl+[` needs kitty — see below) |
| `ctrl+1` … `ctrl+9` | Tab N of the current task — the number the folded rail prints on it (needs kitty — see below) |
| `ctrl+\` | Split right |
| `ctrl+=` | Split down |
| `F2` | Rename the active split, otherwise the tab |
| `F3` | Focus the next split |
| `F4` | Cycle focus forward |
| `F5` | Confirm and reset the active terminal |
| `F7` | Jump to the next Inbox item across all projects |

Project and directory tasks that have never opened a session wait on the empty pane. Enter starts their configured engine (the empty pane names it: "press ⏎ to start Claude"; after a shell child's last shell exits it offers a shell instead); Ctrl+T opens the New session page instead. The sidebar's New shell action also starts these tasks directly. Managed worktree tasks and scratch tasks keep starting automatically.

Overlap resolves by context: `ctrl+w` closes the innermost split when a tab
is split, otherwise the tab. `F2` follows the same rule. `enter` is bound only
by the "no sessions here" pane, which has no input and no tab of its own —
everywhere else in the workspace it reaches the terminal as usual.

New session is `ctrl+a` `n` or `ctrl+a` `t` from anywhere (the sidebar also answers to bare
`n`). It is a prefix sequence, not a direct `ctrl+n`, so the embedded engine
and shell terminals keep `ctrl+n` for readline/emacs next-history.

Both split chords need a terminal speaking the kitty keyboard protocol
(legacy terminals can't encode `ctrl+=`, and `ctrl+\` would be SIGQUIT);
reserving `ctrl+\` also costs the embedded shell its SIGQUIT. If a split
chord does nothing, `rove doctor` says whether your terminal answers the
protocol query — that is the first thing to check.

`ctrl+[` needs kitty for the same reason. Without the protocol it is not a
chord at all: it sends the same byte as `Escape`, so the terminal cannot
tell the two apart and Rove reads it as `Escape` — cycling backwards is
simply unavailable there, with no second binding to fall back on. `ctrl+]`
has its own byte and works everywhere. The consolation is that the ambiguity
resolves in favour of the engine: `ctrl+[` keeps working as `Escape` inside
the embedded terminal, which is what vim and every CLI's cancel key need.

`ctrl+<digit>` needs kitty too. Legacy terminals send nothing for `ctrl+1` and
`ctrl+9`, and `ctrl+2`…`ctrl+8` arrive as control bytes that read as other
keys (`ctrl+3` is `Escape`, `ctrl+8` is Backspace), so those keep their old
meaning there and tab N is reached with `ctrl+]` instead.

## Horizontal keys: `h` / `l`

Wherever `←` / `→` move you sideways — a dialog's engine picker, effort or
status row, the new-task selector fields, the new-task `+ Open folder…`
directory browser (stepping up/into directories while its filter is empty), the
automation schedule segments, the Kanban board's card cursor — `h` and `l` do
the same thing, vim-style. They are always an alternative, never a replacement:
the arrow keys keep working.

`h`/`l` are live only where `←`/`→` already are, and only while nothing is
being typed. A focused text field, the composer, or the sidebar's `/` search
keeps `h` and `l` as ordinary letters. The one deliberate exception is the
sidebar itself: `right` focuses the engine pane, but `l` there already means
"open the row under the cursor", so the sidebar keeps `right` alone. In the
Files pane `h`/`l` already fold and unfold the tree, which is the same shape.

## Sidebar and Files

Bare letters work only while that pane has focus and no dialog or text input
is active.

**Sidebar**

| Key | Action | | Key | Action |
|---|---|---|---|---|
| `n` | New session | | `r` | Rename |
| `enter` | Open | | `b` | Rename branch |
| `l` / `space` | Open the row under the cursor | | `v` | Change engine |
| `o` | Open session directory in your editor | | `s` | Settings |
| `u` | Update page — version check + release notes | | `/` | Search |
| `d` | Remove session (with confirm) | | `x` | Worktrees page |
| `gg` / `shift+g` | Top / bottom | | | |
| `shift+p` | Pin / unpin session | | `right` | Focus the current engine pane |
| `shift+m` | Enter reorder mode (scope-aware: tab / task) | | `t` | Cycle sort (TUI: default → recent → attention → name; web adds `activity`) |

Sidebar row verbs (`b`, `v`, `o`, `d`, `r`, `shift+p`, `shift+m`) act on the
row under the cursor — the highlight `j`/`k` moves, which may differ from the
active task until you press `enter`. Prefix chords (`ctrl+a o`, `ctrl+a p`)
are global and act on the active task, except while the sidebar has focus —
both of them then follow the row under the cursor.

In reorder mode, `j`/`k` moves the highlighted row and `enter` or `esc`
finishes. Project headings aren't cursor rows: a project moves from its
header's menu (**Move to top**, **Move up**, **Move down**).

**Files**

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Move |
| `h` / `l` (or `←`/`→`) | Collapse / expand |
| `enter` | Open in your configured editor; changed files use a Vim/Nvim diff when available, otherwise Rove falls back to its read-only preview |
| `d` | Open a read-only diff in a workspace tab without moving focus. On a directory row it opens everything under it as one combined diff |
| `shift+D` | Open the whole worktree's diff in one tab (**proposed**, awaiting sign-off — the Changes tab's `[D] diff everything` chip does the same with no chord) |
| `r` | Refresh the current file tab |
| `b` | On Changes, switch working-tree changes ⇄ branch vs base |
| `o` | Open audio, video, or PDF files in the system application |
| `a` | Insert an `@path` mention into the engine pane |
| `[` / `]` | Switch file tabs |
| `/` | Search file names and text: `↑`/`↓` move, `enter` opens, `esc` closes (**proposed**, awaiting sign-off) |
| `.` | On All, hide or show dot files and folders (**proposed**, awaiting sign-off) |
| `t` | On Changes, show the changes as a folder tree or a flat list (**proposed**, awaiting sign-off — the Changes tab's `[t] tree view` / `[t] list view` chip does the same with no chord) |

`h` / `l` fold directories on both tabs — on Changes they also expand
and collapse untracked-directory rows. In the Changes tree view, folders
start open, a folder holding only one folder shares its row
(`src/tui/panes/`), and `h` on a change jumps to its folder.

Click a workspace header to fold or unfold its sessions. Search (`/`) temporarily
opens folded projects and task trees. It matches the conversation name, task
title, repo or branch and keeps matching rows’ parents visible. Enter opens
the highlighted task. Escape leaves search. Both restore the saved folds.

Right-click any row for its context menu; `j`/`k` and `⏎` drive it, `⏎` on **Copy** or **More** opens its list beside the menu (the pointer resting there does too), `esc` closes that list first, and a press
anywhere else, or `esc` again, dismisses the menu. Common row actions also have direct
chords. In the web client an open menu also takes letters (PROPOSED): the key printed beside an entry runs it, and any other letter moves the highlight to the next entry that starts with what you typed. A Task or tab row also offers **New session** (a child task sharing the worktree, on the engine this project used last; it has no chord) and **New shell** (a child task sharing the worktree whose `tab-1` is a login shell; it enters the Task first). **New session from this branch**, on a
managed Task with a branch, opens the New session page on that Task's repo with
its branch as the base, so the new Task stacks on the unmerged work (menu-only;
not offered on multi-repo or another machine's Tasks). **Set status** opens a picker over
the six Task statuses and writes the one you choose. **Copy session ID** puts the
id `rove api` Task verbs take (`read-output --task-id <id>`, `land --task-id
<id>`) on the clipboard, and is offered on every Task row. **Copy branch name** and
**Copy path** put the Task's branch or recorded worktree path on the system
clipboard (local clipboard command plus OSC 52, so it also works over SSH);
copying never creates the worktree, and a directory row, whose
stored branch is empty, offers only Copy path. **Run again** re-fires the
Task's stored brief as a new Task, and appears only on a row that recorded
one. **Land into base branch** runs the same land the Worktrees page's `l`
does, and appears only on a managed Task row that has a branch — a
directory row owns no Rove branch to land. On a project
header, **Field notes** reads the repo's durable notes (`rove api note`).
**Open in editor**, **Rename branch**, and
**Change engine** are the `o`, `b`, and `v` chords for the row you clicked;
the engine entry opens a picker over your available engines instead of
cycling, and Rename branch follows the same empty-branch rule as Copy branch
name. (If right-click opens your *terminal's* menu
instead, see [Troubleshooting](./TROUBLESHOOTING.md).)

Right-click a tab in the workspace tab strip for that tab's menu; it makes the
tab active first, and `j`/`k`, `⏎` and `esc` drive it the same way. It offers
**Rename tab** (`F2`) and **Close tab** (`ctrl+w`), **Copy tab address**, which
copies `--task-id <id> --tab <tab>`, the flags `rove api send` and
`read-output` take to reach that one tab (not offered on a preview or diff
tab), and, when the Task has more than one tab, **Close other tabs**, which
asks first and then closes every other tab, ending their sessions. Copy and
Close other tabs have no chord of their own.

## Terminal scrollback

These chords are trapped by Rove while the embedded terminal has focus; the
engine or shell does not receive them.

| Key | Action |
|---|---|
| `ctrl+pageup` | Scroll one page up through buffered terminal output |
| `ctrl+pagedown` | Scroll one page down; reaching the bottom resumes following live output |

The mouse wheel uses the same scrollback. Buffer size is configured in
Settings → General → Terminal and applies to newly opened terminals.

While scrolled back, click **first** beside the line count to jump to the
earliest retained line, or **latest** to return to the bottom and follow new
output. These buttons do not send input to the engine or shell.

Kitty-protocol `shift+enter` is forwarded as xterm modified Enter, including
keypad Enter; the web client's terminal sends the same. This preserves the engine's newline binding instead of sending
a plain Enter; ordinary Enter and legacy terminal sequences keep their existing behavior.

### Copying from it

Drag with the mouse to select, and the selection is copied when you release.
The chords below copy the same selection without the mouse.

| Key | Action |
|---|---|
| `ctrl+c` | Copy when text is selected; interrupt the engine or shell when nothing is |
| `cmd+c` | Copy the selection (macOS) |
| `ctrl+shift+c` | Copy the selection |

`ctrl+c` is selection-aware on every platform. Rove draws the selection
itself, so no terminal emulator knows it is there to claim the chord first —
without this, `ctrl+c` interrupted the engine while text sat highlighted.
Copying clears the selection, so the next `ctrl+c` is an interrupt again, and
`ctrl+c` with nothing selected is always an interrupt.

`cmd+c` and `ctrl+shift+c` only reach Rove on terminals that forward them.
Most emulators keep `cmd+c` for their own copy, which is equivalent; kitty,
Ghostty and iTerm2 can be configured to pass it through. `ctrl+shift+c`
requires a terminal that speaks the kitty keyboard protocol — without it a
terminal sends `ctrl+shift+c` and `ctrl+c` as the same byte, and the
selection-aware `ctrl+c` above is what answers.

## Inbox

`ctrl+a` `i` opens it. What the sections mean and how items clear:
[The TUI → Inbox](TUI.md#inbox).

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Select |
| `enter` | Open the target task and its exact tab when present, then clear the item |
| `d` | Ack (clear) an ATTENTION item without navigating |
| `D` | Ack every ATTENTION item (PROPOSED) |
| `esc` | Close |

## Diff review

In the read-only diff tab, with the workspace focused:

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Move the line cursor |
| `v` | Anchor a range (`v` again cancels) |
| `c` | Write a note |
| `x` | Drop the note the cursor sits inside |
| `s` | Send all unsent notes to the engine |
| `r` | Reload the diff from disk |

These are the defaults; each can be changed in Settings → Keybindings like any
other binding, and the diff's footer names the keys you set. A send with no engine session in the
Task leaves the notes unsent and says so. The workflow:
[The TUI → Diff review](TUI.md#diff-review).

## Workspace pages

All of these pages close with `q`, `esc`, or `ctrl+c`. Their bare letters are
active only while the page has focus.

| Page | Keys |
|---|---|
| Kanban | arrows (or `h`/`l`) move between cards; `tab` changes project; `enter` opens details; `n` creates; `d` deletes; `r` refreshes |
| Routines | `j`/`k` select; `n` creates; `e` pauses/resumes; `s` runs now; `d` deletes; `r` refreshes; `enter` opens the latest run's Task |
| GitHub Issues | `j`/`k` select; `tab` changes repo; `a` toggles "assigned to me"; `r` refreshes; `enter` starts a Task |
| Worktrees | `j`/`k` or arrows select; `l` lands; `d` starts removal; see [Managing worktrees](WORKTREES.md) |
| Update | `j`/`k` selects an action; `u` updates; `r` opens the release page; `enter` runs the selected action |
| Settings | `j`/`k` move; `h`/`l` switch between sections and rows; `/` searches across all settings (`↑`/`↓` select, `enter` jumps to the setting, `esc` cancels — **proposed**, awaiting sign-off) |
| Settings → Engines | `j`/`k` move; `space` switches the focused engine on or off; `r` renames its display label; `d` makes it the global default; `x` resets a built-in engine (or removes a custom one) |
| Settings → Keybindings | `j`/`k` move; `enter` records a new key for the focused binding (`esc` cancels); `backspace` restores its default; `x` unbinds it |

In the Kanban story drawer, `tab` / `shift+tab` walks fields and `ctrl+enter`
activates its primary action: start an unlinked story or open the linked Task.
While creating a story, `ctrl+s` saves without starting and `esc` cancels.
In an existing story, `esc` saves edits and closes, while `ctrl+c` discards
them.

## Customizing

Open Settings → Keybindings (`ctrl+a` `,`). Every binding you can change is a
row. Press `enter` on one, then press the key you want. To put the action
behind the prefix, press the prefix key first and then the stroke. A binding
that takes a pair of keys, such as move down / up, asks for each in turn.
`backspace` restores the default and `x` unbinds. The **Prefix key** row
changes the prefix key itself the same way. A key that cannot work, such
as a bare letter on a binding that is live while you type, is refused with the
reason and nothing is saved.

The web client has the same rows in its Settings → Keybindings. Each binding
shows its keys as keycaps: click one to record a new key, click the `×` inside
it to remove that key, and **Reset** under the name to restore the default.

Each change is written to `~/.rove/settings/keybindings.yaml` and applies at
once. You can also edit that file by hand; it reloads live, no restart, and
your comments survive the edits Settings makes.

```yaml
prefix:
  key: ctrl+a          # or a list: [ctrl+a, ctrl+s]; null disables prefix bindings
  timeoutMs: 5000
  bindings:
    chat.fork.new: f

bindings:
  chat.tab.new: ctrl+t
  sidebar.select: [enter]
  files.createPR: null   # null or [] unbinds

darwin:                  # replaces the same id's `bindings:` entry on this platform
  bindings:
    files.openExternal: cmd+o
```

- A direct override **replaces** that binding's whole chord list.
- `prefix.key` may list several first strokes. Each opens the same command
  layer; hints and the guide print the first one.
- Prefix overrides set second-stroke keys and keep the binding's pane scope.
- Uppercase is a distinct chord: `shift+p` (or just `P`) can be bound apart
  from `p`. Shift with another modifier on a letter (`ctrl+shift+p`) is
  invalid; legacy terminals send the same byte either way.
- Unknown ids and invalid entries are ignored with a warning in
  Settings → Keybindings. A typo never breaks the default keymap.

### Plugin chords

Rove ships none; every plugin chord is your own choice:

```yaml
plugins:
  ctrl+g: pane:examples.lazygit.git
  f6: action:examples.notify.test
```

See [design/plugins.md](./design/plugins.md).

An agent can make these edits for you: Settings → Keybindings → **Change them
with an agent** in the web client opens a Scratch session for it. See
[What an agent may edit](./CONFIGURATION.md#what-an-agent-may-edit).

---

Why each chord sits where it does, and which ones are still open questions:
[design/keybinding-decisions.md](./design/keybinding-decisions.md).
