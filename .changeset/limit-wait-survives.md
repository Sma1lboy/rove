---
"@sma1lboy/rove": patch
---

[daemon][web] A session that waits for its usage limit now goes on when the limit resets even if its engine is gone by then, for example after a restart: Rove reopens the conversation and sends one message. A session you quit, closed, archived or marked done stays closed. When Rove cannot be sure the session went on, it stays in the Inbox with **Continue** instead of being forgotten. If Claude Code goes on by itself at the reset, Rove sends nothing.
