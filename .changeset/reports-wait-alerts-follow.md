---
"@sma1lboy/rove": patch
---

[tui][web] A finished worker's report now waits for the session that started it: if that session is mid-turn or at a permission prompt, the report arrives when the turn ends instead of being lost. Phone pushes and web popups respect muted sessions and the finished-turn setting, and a session that asks you something alerts "needs you" instead of "finished". Inbox rows and the web preview show what a session delivered and how many lines it changed.
