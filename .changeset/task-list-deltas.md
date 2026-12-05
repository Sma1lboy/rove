---
"@sma1lboy/rove": patch
---

[daemon][tui][web] The daemon now sends task-list changes as one-row deltas instead of the whole list, so the TUI, web and phone do much less work when a single session's title, status or PR state changes.
