---
"@sma1lboy/rove": patch
---

[web][tui][daemon] The Context meter reads only the end of a session's transcript, so it costs the same for a 117 MB session as for a new one, and it no longer goes blank when the last reply was an API error. Right after a compaction it shows the compacted size instead of the old one.
