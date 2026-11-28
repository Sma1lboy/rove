---
"@sma1lboy/rove": patch
---

[daemon] Restarting the daemon no longer refills the Inbox: every idle session used to come back as a fresh `done` stamped at the restart, including ones you had already acked. A session that finished while the daemon was down still shows up.
