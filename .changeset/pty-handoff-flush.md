---
"@sma1lboy/rove": patch
---

[daemon] A live PTY host handoff no longer drops the last few milliseconds of terminal output: the outgoing host flushes its coalesced output before it hands each session's screen to the new host, so the restored tab shows everything the engine printed.
