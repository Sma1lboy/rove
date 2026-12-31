---
"@sma1lboy/rove": patch
---

[cli][daemon] Moving running sessions to an updated Rove (`rove pty-host handoff`) no longer ends a session that was just starting again when the move began. Rove also no longer puts an idle session away in the middle of the move, which made the move fail.
