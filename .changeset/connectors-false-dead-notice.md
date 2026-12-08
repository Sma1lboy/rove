---
"@sma1lboy/rove": patch
---

[daemon] WeChat no longer says "The agent stopped before replying" a few seconds after it restarted an agent that is in fact running, or to an allowed sender once the agent has replied to the owner. A Lark message now restarts an agent whose engine exited instead of getting an ERROR reaction every time.
