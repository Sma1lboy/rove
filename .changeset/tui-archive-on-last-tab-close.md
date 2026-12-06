---
"@sma1lboy/rove": patch
---

[tui] Added the opt-in `sidebar.archiveOnLastTabClose` setting (off by default, under Settings → General → Sidebar): when enabled, closing the last tab of a worktree session with `ctrl+w` archives the session and shows a toast with an Undo button to unarchive and reopen it. Directory sessions keep hiding on last close.
