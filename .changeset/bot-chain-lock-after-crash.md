---
"@sma1lboy/rove": patch
---

[bots] Switching a bot's engine right after Rove or the bridge crashed no longer fails with "chat-chain.json is locked by another writer": a lock left by a process that is gone is taken over at once instead of blocking every switch and resumed chat for the next 15 seconds.
