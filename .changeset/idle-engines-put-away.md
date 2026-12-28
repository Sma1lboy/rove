---
"@sma1lboy/rove": patch
---

[daemon] Idle engines are now put away when `engine.idleEvictAbove` is set. A session that had finished but was still unread never counted as idle, and every daemon restart started the quiet time over, so nothing was ever stopped. The unread mark and the Inbox item stay, and opening the session or sending to it continues the same conversation.
