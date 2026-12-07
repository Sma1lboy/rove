---
"@sma1lboy/rove": patch
---

[web][daemon] A bot checks in three times a day (10:00, 14:00, 18:00) without being asked: it looks at what its `SOUL.md` says it cares about, or else at your connectors, and speaks up only when something needs you. Each check-in is one model call per bot; the switch under Up next in the Bot panel turns it off.
