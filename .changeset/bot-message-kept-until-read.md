---
"@sma1lboy/rove": patch
---

[bots] A message that reaches a bot while it is working is no longer lost when its engine dies before reading it. Rove keeps the message and gives it once to the engine it reopens, whether Rove continues the session by itself or you press **Continue**. This is for messages from other sessions, connectors and `rove api send`; what you type in the chat was already kept.
