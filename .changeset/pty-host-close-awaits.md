---
"@sma1lboy/rove": patch
---

[tui][web] Closing the terminal host while it is already shutting itself down now waits for that shutdown to finish, instead of returning while it is still cleaning up its socket files.
