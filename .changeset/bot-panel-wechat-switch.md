---
"@sma1lboy/rove": patch
---

[web][daemon] A bot's panel says where WeChat messages go and has a switch to send them to that bot; turning it off sends them back to the session that had them. `rove weixin agent off` now goes back to that session too, instead of staying on the one it was pointed at.
