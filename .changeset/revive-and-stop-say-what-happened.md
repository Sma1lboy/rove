---
"@sma1lboy/rove": patch
---

[cli] `rove api tab-revive` no longer says `resumed: true` when the engine reopens and exits at once, for example because it cannot find the conversation: it fails with what the engine printed. `rove api interrupt` no longer says it stopped a turn when the engine has already exited to its shell
