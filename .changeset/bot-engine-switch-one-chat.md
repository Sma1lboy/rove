---
"@sma1lboy/rove": patch
---

[web] Switching a bot to another engine no longer starts its chat over: the earlier messages stay, the next message hands the new engine what was said, and switching back resumes the earlier engine's own conversation. The switch asks first, a busy bot asks you to stop it, and "Earlier conversations" lists the bot's past sessions to resume on their own engine.
