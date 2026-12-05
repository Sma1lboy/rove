---
"@sma1lboy/rove": patch
---

[daemon] When WeChat or Lark is not connected, the daemon no longer loads their code when it starts, and WeChat no longer keeps an idle connection to the daemon open. Connecting one later still starts it within a few seconds, without restarting the daemon.
