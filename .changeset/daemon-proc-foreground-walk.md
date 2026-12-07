---
"@sma1lboy/rove": patch
---

[daemon] On Linux, the daemon's check for which engine runs in each terminal reads `/proc` instead of starting `ps` twice. A shell tab with new output no longer costs two child processes every few seconds.
