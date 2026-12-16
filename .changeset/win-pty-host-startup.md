---
"@sma1lboy/rove": patch
---

[daemon] Start the Windows Node PTY host socket immediately while the session job launcher compiles in the background, raise the PTY host spawn boot wait to match the daemon (20s), and dump `pty.log`/`daemon.log` when Desktop CI smoke checks fail.
