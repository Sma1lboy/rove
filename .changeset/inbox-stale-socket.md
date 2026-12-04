---
"@sma1lboy/rove": patch
---

[daemon] Relay inbox messages stop timing out after the network changes. The bridge now reopens its inbox connection every five minutes and logs when that connection drops, so a connection the relay still thinks is open can no longer swallow messages until a restart.
