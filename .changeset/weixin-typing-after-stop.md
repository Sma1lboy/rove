---
"@sma1lboy/rove": patch
---

[daemon] A WeChat message still being handled when the daemon stops no longer leaves a typing loop that spins the daemon for up to 30 seconds, and a message the restarted agent never took is reported as failed instead of "started it again, it will reply here".
