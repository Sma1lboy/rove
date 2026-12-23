---
"@sma1lboy/rove": patch
---

[cli] Inside a session, `rove api` waits up to about 20 seconds for a daemon that is busy or restarting. It used to fail with `BAD_DAEMON` after 3 seconds.
