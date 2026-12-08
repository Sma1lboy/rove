---
"@sma1lboy/rove": patch
---

[cli] A message from another session arrives as one message again. In a long-running bot or other headless session, `rove api send` could deliver the `[ROVE PEER]` header and the text as two messages, so the text looked like it came from you. Multi-line messages to ACP engines are no longer cut into one turn per line. A `send` to a session that is still running its repo init script now waits and delivers instead of reporting that the engine exited. A second Rove on the machine (a source checkout, another version) no longer changes which `rove` a running session's commands use, so the reply command in a message stops pointing at a checkout that may be deleted.
