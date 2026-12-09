---
"@sma1lboy/rove": patch
---

[web][tui][daemon] An account Magpie could not read now shows as "couldn't read" with a hint to refresh it in Magpie, instead of its last windows from days ago showing as 100% left. Readings are dated by Magpie's `asOf`, those over a day old are marked old and lose the slot to fresher accounts, and windows whose reset has passed are dropped.
