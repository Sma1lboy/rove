---
"@sma1lboy/rove": patch
---

[web] A message you send to a working bot now reaches it at its next step instead of when the whole turn is over. The command it is running keeps going. Before, a bot in a 15-minute turn read your message 15 minutes later, while messages from other sessions went in ahead of yours. Cmd+Enter still waits for the turn to end and Option+Enter still stops it first, the same keys as in any other session. A message you wrote before the bot asked a question no longer waits behind that question. Messages sent quickly one after another keep their order, and ones a stopped bot still holds stay in view. Works for Claude, Magpie, Codex and Antigravity bots; Antigravity needs CLI 1.5.0 or later, and with an older one the row says the message waits for the turn to end.
