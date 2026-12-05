---
"@sma1lboy/rove": patch
---

[tui][web] Open terminals now survive `rove pty-host handoff`: they reconnect to the new host within about three seconds and replay only the missed output, instead of the TUI showing the session as dead or the web terminal freezing.
