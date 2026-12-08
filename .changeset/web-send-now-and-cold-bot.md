---
"@sma1lboy/rove": patch
---

[web] Each message waiting above the message box has a Send now button: it stops the running turn so the waiting messages go out at once. Sending to a bot whose agent has never been started now starts it instead of failing, and a send that fails because the agent is not running says so in plain words.
