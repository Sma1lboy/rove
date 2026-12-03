---
"@sma1lboy/rove": patch
---

[daemon] **Daemon state survives a restart** — A prompt one session sent another is still tracked after `rove daemon restart` and follows its worker to done. A message already delivered to the inbox can no longer be replayed right after a restart, and a crash record is no longer lost when the terminal host and the daemon write at the same moment.
