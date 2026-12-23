---
"@sma1lboy/rove": patch
---

[tui][web] Landing a session, or removing its worktree from any client, no longer also shows a red "Worktree is gone … run rove doctor" notice in the terminal app; a worktree deleted outside Rove still does. Stopping an engine with Ctrl-C no longer marks the session as failed or adds it to the Inbox, and a question the engine was asking when it quit no longer keeps waiting for your answer.
