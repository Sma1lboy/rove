---
"@sma1lboy/rove": patch
---

[daemon][web] On Windows source checkouts, `rove --web` and Rove Desktop find the Node PTY host entry at its `daemon/pty/` path again instead of failing to launch, and Rove Desktop logs bridge startup errors and exits immediately during smoke runs instead of hanging on a dialog.
