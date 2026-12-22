---
"@sma1lboy/rove": patch
---

[web][cli][tui] An answer goes only to the question you were looking at. If a bot's question changes, closes or first appears while you are writing, the message is not sent: your words stay in the box, a line says why, and pressing Send again sends them to the question now open. Taking back a queued message either stops it or tells you it is already going in, never both. When a running engine is stopped from outside, the terminal and the TUI now say so and offer the conversation back instead of pointing at the engine settings.
