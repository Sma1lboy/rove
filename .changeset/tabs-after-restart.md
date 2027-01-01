---
"@sma1lboy/rove": patch
---

[tui] Closing a session's tab after Rove's daemon has restarted, as it does on every update, closes it. Before, the session's engine was ended and a new one started in its place, without the conversation.
