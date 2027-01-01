---
"@sma1lboy/rove": patch
---

[web][tui][cli] WeChat is more reliable. Logging out or binding another account takes effect at once. A message that arrives while Rove restarts reaches the bot once, not twice. When the bot does not confirm a message, the reply says it may have arrived. A routine that was running when Rove started still reports. An emoji where a long message is split stays whole.
