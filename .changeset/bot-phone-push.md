---
"@sma1lboy/rove": patch
---

[cli][daemon][web] Bots, routines and scripts can now reach your phone: `rove api notify --push` also sends the notice as Web Push to every phone and browser that turned on **Notify when this page is closed**, even while a Rove page is open, and with no WeChat 24-hour reply window. The notification is titled with `--source` or the sending session's name (a bot's name), and each sender gets 6 pushes an hour (20 for everyone together); past that the toast still shows and the reply says `pushed: false`. New bots are told to use it for reports and alerts.
