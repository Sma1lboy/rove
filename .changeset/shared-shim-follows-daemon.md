---
"@sma1lboy/rove": patch
---

[cli] A message from another session could still reach a long-running session as two messages when a second, older Rove was installed on the machine: the sender's `rove` was the shared `~/.rove/bin/rove`, which the older install kept pointing at itself. The daemon now keeps that script on its own install.
