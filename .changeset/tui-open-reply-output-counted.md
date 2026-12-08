---
"@sma1lboy/rove": patch
---

[tui] Terminal output that arrives together with the reply to opening a session is now drawn after the replayed history and counted, so a later reconnect (for example after the PTY host hands over to a new one during an update) no longer repeats the last line or draws new output above older output.
