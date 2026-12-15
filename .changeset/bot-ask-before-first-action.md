---
"@sma1lboy/rove": patch
---

[web] New bot has an "Ask before it acts" switch on the permission line. A bot created with it on starts in Ask first: from its first step, running a command or changing a file waits in its chat for you to allow or deny it, and it stays that way after a restart. Which steps ask is up to the engine. Off by default; existing bots are unchanged. If the engine cannot be switched to asking it does not start, and an older Rove creates nothing rather than a bot without prompts.
