---
"@sma1lboy/rove": patch
---

[tui] [web] [cli] A session working on a Windows computer now shows as running when Rove's daemon there was started over SSH and the session on the desktop. Before, Rove saw no engine in it: it looked idle, messages were refused, and continuing or waking it could close the conversation that was still running.
