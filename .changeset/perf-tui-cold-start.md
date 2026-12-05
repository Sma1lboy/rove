---
"@sma1lboy/rove": patch
---

[tui] Rove opens faster: the daemon connection and the terminal cell-size query start while the interface code is still loading, engine hook setup and the skill check run after the first frame, and the code for Settings, New session, Update, Worktrees, Routines, Mods, Issues, Kanban and the file pane loads in the background after the first frame instead of before it.
