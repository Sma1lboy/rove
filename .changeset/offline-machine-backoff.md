---
"@sma1lboy/rove": patch
---

[daemon] A remote machine that is off or asleep is now retried every 30 seconds instead of every 5, so the daemon starts about 2 ssh processes a minute for it instead of 12. When the machine comes back it reconnects within 30 seconds.
