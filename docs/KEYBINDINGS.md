# Keybindings

Press `F1` inside Rove for the live keymap, including your overrides.

## How keys work

Keys follow three patterns, scoped either Rove-wide or to the focused pane:

| Pattern | Example | Used for |
|---|---|---|
| Bare letter | `n`, `d`, `r` | Focused-pane actions (not while typing) |
| One press | `ctrl+t`, `ctrl+w` | Frequent global actions |
| Prefix sequence | `ctrl+a` then `i` | Less frequent commands |

Inside an embedded terminal, unclaimed keys pass straight to the engine. `ctrl+a` still works there; press `ctrl+q` to return focus to the sidebar.

Tapping the prefix opens the command guide and marks on-screen buttons with their shortcuts. Switch **Settings → Keybindings → Prefix tap** to **Complete guide only** to hide those badges.

## Rove Desktop on macOS

On macOS Desktop, every one-press `ctrl+<key>` shortcut becomes `cmd+<key>`: `cmd+t`, `cmd+w`, `cmd+]` / `cmd+[`, `cmd+1`…`cmd+9`, `cmd+pageup` / `cmd+pagedown`, and dialog shortcuts (`cmd+s`, `cmd+f`, `cmd+a`). `cmd+k` opens search, `cmd+,` opens Settings, and `cmd+n` opens New session. All four (`cmd+k`, `cmd+,`, `cmd+n`, `cmd+t`) work inside text fields, and the menu bar reflects live shortcut changes from Settings.

Actions that only had a function key or a bare key also get a Mac key. The old key still works.

| Mac key | Action | Also |
|---|---|---|
| `cmd+d` | Split right | `cmd+\` |
| `cmd+shift+d` | Split down | |
| `cmd+alt+down` | Focus the next split | `F3` |
| `cmd+alt+right` / `cmd+alt+left` | Focus the next / previous pane | `F4`, `ctrl+a` `l` / `h` |
| `ctrl+tab` / `ctrl+shift+tab` | Next / previous tab | `cmd+]` / `cmd+[` |
| `cmd+shift+i` | Rename the tab or split | `F2` |
| `cmd+/` | Keybindings help | `F1` |
| `cmd+j` | Jump to the next session that needs you | `F7` |
| `cmd+f` | Search sessions, from any pane | `/` in the sidebar |
| `cmd+backspace` | Remove the session under the sidebar cursor | `d` |
| `cmd+alt+r` | Reset the terminal | `F5` |
| `cmd+plus` / `cmd+-` / `cmd+0` | Zoom in / out / actual size | |

`cmd+=` no longer splits: it zooms in, as in other Mac apps. `cmd+shift+d` and `cmd+shift+i` are built in only. Settings cannot record Shift with Command and a letter, because the shared keybindings file has no such key.

- The prefix stays `ctrl+a`.
- `ctrl+c` interrupts the engine (or copies a selection); `cmd+c` copies.
- `cmd+q` quits the app (`ctrl+q` is unused); **Close Window** moves to `cmd+shift+w`.
- Hold Command instead of Ctrl to open the direct-shortcut guide.
- Unclaimed `ctrl` chords (including `ctrl+w` and `ctrl+e`, which is unbound on all platforms) pass to the embedded terminal.

Shortcuts recorded with Command in **Settings → Keys** save as `ctrl+<key>` in `~/.rove/settings/keybindings.yaml` so one file works across macOS Desktop (`cmd`), Linux/Windows Desktop, web, and TUI (`ctrl`).

## Search actions

Press `ctrl+a` `/` (`cmd+k` on macOS Desktop) to open the command palette: search available actions, session titles, and conversation text (2+ characters). Inside `F1` help, press `/` to filter bindings. In the sidebar, `/` searches sessions.

## The prefix

Tap `ctrl+a`, then press the second key within 5 seconds. Press `esc` to cancel.

| Sequence | Action |
|---|---|
| `ctrl+a` `/` | Open command palette |
| `ctrl+a` `f` | Fork child session in new worktree (up to 5 attempts) |
| `ctrl+a` `c` | Continue chat in another engine (same directory) |
| `ctrl+a` `i` | Open Inbox |
| `ctrl+a` `tab` | Switch to previous session (proposed) |
| `ctrl+a` `h` / `l` | Move focus left / right across panes |
| `ctrl+a` `o` | Open session directory in your editor |
| `ctrl+a` `m` | Reorder sidebar rows |
| `ctrl+a` `n` / `t` | New session |
| `ctrl+a` `q` | Focus sidebar |
| `ctrl+a` `w` | Close active split or tab (works in browsers too) |
| `ctrl+a` `1` / `2` / `3` | Kanban / Routines / Issues (when mod installed) |
| `ctrl+a` `z` | Toggle Files pane |
| `ctrl+a` `,` | Open Settings |
| `ctrl+a` `p` / `P` | Create PR for active or highlighted session |
| `ctrl+a` `k` | Pull failing PR check logs into engine (proposed) |
| `ctrl+a` `u` | Merge base branch into worktree (proposed) |
| `ctrl+a` `r` | Redraw screen, or refresh Rove when daemon is outdated (proposed) |

`ctrl+a` `c` forks natively for Claude and Codex and hands off transcripts for other built-in engines ([Engines](./ENGINES.md#resuming-and-forking)). When the **DAEMON OUT OF DATE** banner shows, `ctrl+a` `r` restarts the daemon and relaunches the TUI (live sessions survive).

## Hold ctrl to reveal follow-up keys

Hold Ctrl (Command on macOS Desktop) for 400 ms to display available direct shortcuts for the current focus. Release or press any key to close it. Requires a terminal supporting the kitty keyboard protocol ([Troubleshooting](./TROUBLESHOOTING.md#holding-ctrl-does-not-open-the-direct-shortcut-guide)).

## One-press keys

| Key | Action |
|---|---|
| `F1` | Open live keymap (any pane) |
| `ctrl+q` | Focus sidebar; press again there to quit immediately |
| `ctrl+t` | Open New session page |
| `ctrl+w` | Close active split, or active tab if unsplit |
| `enter` | Reopen session when all tabs are closed |
| `ctrl+[` / `ctrl+]` | Previous / next tab (`ctrl+[` needs kitty protocol) |
| `ctrl+1` … `ctrl+9` | Jump to tab N (needs kitty protocol) |
| `ctrl+\` | Split right (needs kitty protocol) |
| `ctrl+=` | Split down (needs kitty protocol) |
| `F2` | Rename active split, or tab if unsplit |
| `F3` | Focus next split |
| `F4` | Cycle focus forward |
| `F5` | Confirm and reset active terminal |
| `F7` | Jump to next Inbox item |

In a browser where `ctrl+w` closes the browser tab, use `ctrl+a` `w` instead. `ctrl+n` stays unbound so embedded terminals keep readline history navigation. Run `rove doctor` if kitty-protocol chords (`ctrl+[`, `ctrl+\`, `ctrl+=`, `ctrl+1`–`9`) do not respond.

## Horizontal keys: `h` / `l`

Whenever no text field has focus, `h` and `l` mirror `←` and `→` in pickers, dialogs, schedule fields, Kanban cards, and the Files tree. In the sidebar, `l` opens the highlighted row and `right` focuses the engine pane.

## Sidebar and Files

Bare letters work only while that pane has focus and no dialog or input is active.

**Sidebar**

| Key | Action | | Key | Action |
|---|---|---|---|---|
| `n` | New session | | `r` | Rename |
| `enter` | Open | | `b` | Rename branch |
| `l` / `space` | Open highlighted row | | `v` | Change engine |
| `o` | Open directory in editor | | `s` | Settings |
| `u` | Update page | | `/` | Search sessions |
| `d` | Remove session (with confirm) | | `x` | Worktrees page |
| `gg` / `shift+g` | Top / bottom | | `right` | Focus engine pane |
| `shift+p` | Pin / unpin session | | `t` | Cycle sort order |
| `shift+m` | Reorder mode (`j`/`k` move, `enter`/`esc` end) | | | |

Row verbs (`b`, `v`, `o`, `d`, `r`, `shift+p`, `shift+m`) act on the highlighted row. `ctrl+a` `o` and `ctrl+a` `p` act on the active session, or on the highlighted row when the sidebar is focused.

Right-click any workspace, session, or tab row for its context menu (`j`/`k` move, `enter` runs, `esc` closes; web menus also accept letter shortcuts):

- **Session rows:** New session (child in same directory), New shell, New session from this branch, Continue in another engine, Set status, Copy session ID / branch / path, Run again, Land into base branch, Open in editor, Rename branch, Change engine, Mute notifications, Delete.
- **Workspace headers:** Group and sort, Move to top / up / down, Field notes (`rove api note`).
- **Tab strip:** Rename tab (`F2`), Close tab (`ctrl+w` / `ctrl+a` `w`), Copy tab address (`--task-id <id> --tab <tab>`), Close other tabs.

**Files**

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Move |
| `h` / `l` (or `←`/`→`) | Collapse / expand directory |
| `enter` | Open in editor (changed files open diff if supported) |
| `d` | Open read-only diff tab (file or directory) |
| `shift+D` | Diff entire worktree in one tab (proposed) |
| `r` | Refresh file tab |
| `b` | Toggle working-tree changes vs branch diff |
| `o` | Open audio, video, or PDF in system app |
| `a` | Insert `@path` mention into engine pane |
| `[` / `]` | Switch file tabs |
| `/` | Search file names and text (proposed) |
| `.` | Toggle dotfiles on All tab (proposed) |
| `t` | Toggle tree vs flat view on Changes (proposed) |

## Terminal scrollback

| Key | Action |
|---|---|
| `ctrl+pageup` | Scroll one page up |
| `ctrl+pagedown` | Scroll one page down (bottom resumes live follow) |

The mouse wheel scrolls the same buffer. Click **first** or **latest** beside the line count to jump to either end. `shift+enter` forwards modified Enter so engines keep their newline binding.

### Copying from it

Drag to select and auto-copy on release, or use:

| Key | Action |
|---|---|
| `ctrl+c` | Copy selection when text is selected; otherwise interrupt |
| `cmd+c` | Copy selection (macOS) |
| `ctrl+shift+c` | Copy selection (requires kitty protocol) |

## Inbox

Open with `ctrl+a` `i` ([The TUI → Inbox](TUI.md#inbox)):

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Select item |
| `enter` | Open target session/tab and clear item |
| `d` | Clear ATTENTION item without opening |
| `D` | Clear all ATTENTION items (proposed) |
| `esc` | Close |

## Diff review

In a read-only diff tab with the workspace focused ([The TUI → Diff review](TUI.md#diff-review)):

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Move line cursor |
| `v` | Anchor line range (`v` again cancels) |
| `c` | Add line note |
| `x` | Delete note under cursor |
| `s` | Send all unsent notes to engine |
| `r` | Reload diff from disk |

## Workspace pages

Every page closes with `q`, `esc`, or `ctrl+c`:

| Page | Keys |
|---|---|
| Kanban | `h`/`l` move; `tab` repo; `enter` open; `n` new; `d` delete; `r` refresh |
| Routines | `j`/`k` move; `n` new; `e` pause; `s` run; `d` delete; `r` refresh; `enter` open |
| GitHub Issues | `j`/`k` move; `tab` repo; `a` assigned to me; `r` refresh; `enter` start |
| Worktrees | `j`/`k` select; `l` land; `d` remove ([Worktrees](WORKTREES.md)) |
| Update | `j`/`k` select; `u` update; `r` release page; `enter` run |
| Settings | `j`/`k` move; `h`/`l` sections; `/` search settings (proposed) |
| Settings → Engines | `j`/`k` move; `space` toggle; `enter` command; `r` rename; `d` default; `x` reset/remove |
| Settings → Keybindings | `j`/`k` move; `enter` record; `backspace` reset; `x` unbind |

In the Kanban story drawer: `tab`/`shift+tab` walks fields, `ctrl+enter` starts or opens the session, `ctrl+s` saves a new story, `esc` cancels new or saves existing, and `ctrl+c` discards edits.

## Customizing

Edit bindings in **Settings → Keybindings** (`ctrl+a` `,`): press `enter` to record a key (press the prefix first to bind behind it), `backspace` to reset, or `x` to unbind. In the web and desktop apps, click a keycap to record, click `×` to remove it, or click **Reset**.

Changes write to `~/.rove/settings/keybindings.yaml` and reload live with no restart:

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

- Direct overrides replace that binding's entire chord list; `null` or `[]` unbinds it.
- Prefix overrides change the second stroke while keeping the original pane scope.
- Uppercase letters (`shift+p` or `P`) are distinct chords; `ctrl+shift+<letter>` is invalid.
- Unknown ids and invalid entries show warnings in Settings without breaking the rest of the keymap.

### Plugin chords

Rove ships no default plugin chords. Bind them under `plugins:`:

```yaml
plugins:
  ctrl+g: pane:examples.lazygit.git
  f6: action:examples.notify.test
```

In the web app, **Settings → Keys → Change them with an agent** opens a Scratch session to edit `keybindings.yaml` for you ([What an agent may edit](./CONFIGURATION.md#what-an-agent-may-edit)). For chord rationale, see [design/keybinding-decisions.md](./design/keybinding-decisions.md).
