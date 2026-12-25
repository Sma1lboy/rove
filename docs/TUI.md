# The TUI

The terminal UI has three panes: **Sessions** (workspaces, sessions, and tabs), **Workspace** (active engine, shell, mod, or diff tab), and **Files** (optional side pane). Key tables live in [Keybindings](KEYBINDINGS.md); core concepts live in [Concepts](CONCEPTS.md).

![Rove's three panes: sessions on the left, the engine session in the middle, changed files on the right](assets/workspace.png)

## Workspace, focus, and mouse

Click any pane or row to focus it. Press `F4` to cycle focus, `ctrl+a` `h`/`l` to move left/right, `ctrl+q` to return to the sidebar, and `→` from the sidebar to enter the active engine tab.

- **Row menu:** right-click any session row for **New session** (child session in the same directory), **New shell**, **Open in editor**, **Run again**, **Rename**, **Pin**, **Sync with base**, **Land into base branch**, **Copy** (ID, branch, or path), **More** (**Continue in another engine…**, **New session from this branch**, **Move session to…**, **Reorder row**, **Rename branch**, **Change engine**, **Mute notifications**), **Archive**, and **Remove session**. A bot's row has its own short menu: **Rename**, **Pin**, **Copy session ID**, **Hide from sidebar** and **Delete bot…** ([Bots](./BOTS.md)).
- **Workspace menu:** right-click a workspace header for **New session**, **Field notes** (`↑`/`↓` browse, `d` retire), **Move to top / up / down**, and **Remove workspace**. Right-click **Ungrouped** for **New session (no folder)** or **New shell**.
- **Tab menu:** right-click a workspace tab for **Rename tab**, **Close tab**, **Continue in another engine…** (on engine tabs), **Copy tab address**, **Copy session ID**, and **Close other tabs**.
- **Sidebar width & fold:** drag the sidebar's right edge to resize (double-click to reset). Folded workspaces show their initial letter above one compact row per session (`status glyphs`, `glyph + initials`, or `colour band only`).
- **Collapsed workspaces:** click a workspace header to collapse it. Sessions waiting for your answer and sessions that hit an error stay listed, under their parent session.
- **Archived sessions:** `ctrl+a` `/` finds them by title. Opening one shows its conversation; press `enter` there to unarchive it.
- **Files pane:** hidden by default. Toggle with `ctrl+a` `z` or the top-right **Files** button.

With no sessions yet, the workspace shows a welcome panel checking installed engines and sign-ins (same check as `rove doctor`).

## Worktree audit and cleanup

Press `x` in the sidebar to open the **Worktrees** page: lists all non-main worktrees across saved workspaces with dirty, remote, and PR state. Press `l` to land a branch or `d` to remove a worktree (**dirty deletion requires a second confirmation**). See [Managing worktrees](WORKTREES.md).

## Narrow terminals (phone SSH)

Below **70 columns** (configurable via `layout.narrowBelow`; `0` disables), the TUI switches to single-pane mode:

- Sidebar and workspace alternate (`‹ Sessions` or `ctrl+q` returns to the sidebar; `↩ Recent: <title>` jumps back to your last session).
- The Files pane is hidden (asking for it says the window is too narrow), and the tab strip compresses to the active tab plus a `2/3` counter.

In a short window at any width, long forms and confirmations scroll: the focused field stays on screen, the buttons and key hints stay at the bottom, and a line says how many rows are above or below. Routines drop their frames to fit more rows.

## In this section

- [Status glyphs](TUI-STATUS.md)
- [Create and manage sessions](TUI-SESSIONS.md)
- [Inbox](TUI-INBOX.md)
- [Files pane and attachments](TUI-FILES.md)
- [Tabs and splits](TUI-TABS.md)
- [Kanban, Routines and Issues pages](TUI-PAGES.md)
- [Settings, updates and quota](TUI-SETTINGS.md)
