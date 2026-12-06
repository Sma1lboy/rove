# Tabs and splits

`ctrl+[` / `ctrl+]` switch tabs, `F2` renames, and `ctrl+w` closes the active split or tab (closing the last tab leaves an empty pane — press `enter` to reopen — or archives a worktree session with an Undo toast when `sidebar.archiveOnLastTabClose` is enabled in **Settings → General → Sidebar**).

![A session split into two side-by-side terminal panes running git log and bun test alongside the Files pane](assets/sessions/tui-tabs-splits.png)

Press `ctrl+\` to split right, `ctrl+=` to split down (opens your login shell in the same worktree), and `F3` to cycle split focus.

Drag to select and copy at a plain shell prompt; inside mouse-aware apps (Claude Code, Codex, `vim`), hold `shift` while dragging to select. On Windows, `ctrl+c` copies an active Rove selection instead of interrupting.
