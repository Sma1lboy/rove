---
"@sma1lboy/rove": patch
---

[web][tui] A bot's row in the sidebar has its own short menu: Change look, Rename, Pin, Copy and Delete bot. The session actions (new session, new shell, continue in another engine, open in editor, archive, remove session) are gone from it, and so are their keys on a bot's row. Delete bot asks first, then removes the bot's session, its check-in routine and its home folder with its soul and memory; before, removing a bot's session left all of that behind.
