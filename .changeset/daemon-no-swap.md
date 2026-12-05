---
"@sma1lboy/rove": patch
---

[daemon][cli][tui] `rove daemon stop` no longer stops a daemon that serves a different home, so a script with a throwaway `ROVE_HOME_DIR` and an inherited socket path can't take down your real daemon. A client that finds a live daemon not answering no longer kills and replaces it with its own version: the TUI shows a "daemon not answering" banner and keeps retrying, and `rove daemon restart` replaces it.
