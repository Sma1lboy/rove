---
"@sma1lboy/rove": patch
---

[cli][daemon] When Windows hides a daemon's process details, Rove waits for its socket to close before restarting. If the socket stays open without answering, `rove --web` and `rove doctor` tell you where to retry the restart instead of reporting a stuck startup or a stale PID.
