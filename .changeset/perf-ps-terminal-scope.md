---
"@sma1lboy/rove": patch
---

[web][cli] Checking which engine runs in a session now reads only that session's terminal instead of every process on the machine, so the web session list and `rove api get-task` spend about a sixth of the CPU on it.
