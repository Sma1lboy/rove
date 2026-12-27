# Keys by pane

Default shortcuts scoped to each pane and workspace page, active only while that surface has focus.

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
| `shift+m` | Reorder mode (`j`/`k` move, `enter`/`esc` end) | | `q` | Quit (with confirm) |

Row verbs (`b`, `v`, `o`, `d`, `r`, `shift+p`, `shift+m`) act on the highlighted row. `ctrl+a` `o` and `ctrl+a` `p` act on the active session, or on the highlighted row when the sidebar is focused.

Right-click any workspace, session, or tab row for its context menu (`j`/`k` move, `enter` runs, `esc` closes; web menus also accept letter shortcuts):

- **Session rows:** New session (child in same directory), New shell, New session from this branch, Continue in another engine…, Copy session ID / branch name / path, Run again, Land into base branch, Open in editor, Rename branch, Change engine, Mute notifications, Remove session.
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

Open with `ctrl+a` `i` ([The TUI → Inbox](TUI-INBOX.md)):

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Select item |
| `enter` | Open target session/tab and clear item |
| `d` | Clear ATTENTION item without opening |
| `D` | Clear all ATTENTION items (proposed) |
| `esc` | Close |

## Diff review

In a read-only diff tab with the workspace focused ([The TUI → Diff review](REVIEW-TUI.md#diff-review)):

| Key | Action |
|---|---|
| `j` / `k` (or arrows) | Move line cursor |
| `v` | Anchor line range (`v` again cancels) |
| `c` | Add line note |
| `x` | Delete note under cursor |
| `s` | Send all unsent notes to engine |
| `r` | Reload diff from disk |
| `/` | Search the diff; `enter` / `shift+enter` next / previous match, `esc` back to the diff (web, proposed) |

## Workspace pages

Every page closes with `q`, `esc`, or `ctrl+c`:

| Page | Keys |
|---|---|
| Kanban | `h`/`l` move; `tab` workspace; `enter` open; `n` new; `d` delete; `r` refresh |
| Routines | `j`/`k` move; `n` new; `e` pause; `s` run; `d` delete; `r` refresh; `enter` open; `/` filter, `enter` keep, `esc` clear (proposed) |
| GitHub Issues | `j`/`k` move; `tab` workspace; `a` assigned to me; `r` refresh; `enter` start |
| Worktrees | `j`/`k` select; `l` land; `d` remove ([Worktrees](WORKTREES.md)) |
| Update | `j`/`k` select; `u` update; `r` release page; `enter` run |
| Settings | `j`/`k` move; `h`/`l` sections; `/` search settings (proposed) |
| Settings → Engines | `j`/`k` move; `space` toggle; `enter` command; `r` rename; `d` default; `x` reset/remove |
| Settings → Keybindings | `j`/`k` move; `enter` record; `backspace` reset; `x` unbind |

In the Kanban story drawer: `tab`/`shift+tab` walks fields, `ctrl+enter` starts or opens the session, `ctrl+s` saves a new story, `esc` keeps a new story as a draft or saves an existing one, and `ctrl+c` leaves without saving; the text is there when you open the story again.
