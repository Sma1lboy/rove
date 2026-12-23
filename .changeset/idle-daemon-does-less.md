---
"@sma1lboy/rove": patch
---

[tui][web] Rove uses less CPU while sessions work. On macOS it runs `git status` for a working session only after a file in its folder changed, and once a minute otherwise; before, it ran every 6 seconds for each one. A Lark connector whose `lark-cli` fails at once now waits longer between tries, up to 5 minutes, and tries again right away when you reconnect it. The record of running turns is saved once a minute instead of once a minute per session.
