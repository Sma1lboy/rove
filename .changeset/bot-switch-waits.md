---
"@sma1lboy/rove": patch
---

[web] [ios] [android] [daemon] Switching a bot to another engine now waits for as long as that engine is still starting. Before, one that took more than 12 seconds left the bot on the wrong conversation, and messages it had answered were marked as not sent. A bot already in that state lines up again after the update, with both conversations kept.
