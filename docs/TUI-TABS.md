# Tabs and splits

`ctrl+[` / `ctrl+]` switch tabs, `F2` renames, and `ctrl+w` closes the active split or tab (closing the last tab leaves an empty pane — press `enter` to reopen — or archives a worktree session with an Undo toast when `sidebar.archiveOnLastTabClose` is enabled in **Settings → General → Sidebar**).

Closing an agent tab that has a conversation shows a **Closed** toast with **Undo**. Undo puts the tab back where it was and resumes the same conversation (splits are not restored). Engines that can't resume a session by ID get no toast.

![A session split into two side-by-side terminal panes running git log and bun test alongside the Files pane](assets/sessions/tui-tabs-splits.png)

Press `ctrl+\` to split right, `ctrl+=` to split down (opens your login shell in the same worktree), and `F3` to cycle split focus.

Drag to select: letting go of the mouse copies the text, so you can paste right away. Inside mouse-aware apps (Claude Code, Codex, `vim`) the drag goes to the app, which does its own selecting and copying; hold `shift` while dragging to use Rove's selection instead. On Windows, `ctrl+c` copies an active Rove selection instead of interrupting.
