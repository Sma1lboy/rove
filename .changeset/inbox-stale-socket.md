---
"@sma1lboy/rove": patch
---

[daemon] Relay inbox messages stop timing out after the network changes. The bridge now checks its inbox connection every fifteen seconds and reconnects when the relay stops answering, so a connection that died silently no longer swallows messages until a restart.
