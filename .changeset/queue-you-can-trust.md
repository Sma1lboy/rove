---
"@sma1lboy/rove": patch
---

[web][cli] Queued messages survive restarts. A message waiting for a turn to end is still there after Rove or a bot restarts, and it goes in once. If Rove was cut off while a message was going in, that message is marked "Check if it arrived" and is not sent again by itself. A message queued for an engine that stopped goes in when the engine is back. In web chat and in `rove api queue-list`, each queued message now says what it is waiting for: your answer, a usage limit, or a stopped session.
