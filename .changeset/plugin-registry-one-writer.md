---
"@sma1lboy/rove": patch
---

[tui][web][cli] Installing, removing, enabling or disabling a plugin from two places at once (a TUI, the web, `rove plugin`) no longer loses one of the changes. Each used to rewrite the whole `plugins.json` from its own read, so the later write could drop a plugin the other had just registered; the changes now apply one at a time, each to the file as it is then.
