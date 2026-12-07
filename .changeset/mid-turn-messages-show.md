---
"@sma1lboy/rove": patch
---

[web][tui][daemon] A message you send while Claude is still working now appears in the conversation where it was sent. Claude folds such a message into the running turn, and Rove was not reading it back, so in the web chat it stayed marked "Queued" after it had been answered. A queued message with a picture attached shows the picture, not its file path.
