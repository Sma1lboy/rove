---
"@sma1lboy/rove": patch
---

[cli] `rove pty-host handoff` can be run any number of times and keeps every session. It checks each session afterwards and names any that were lost, and `rove update` and `rove doctor` now suggest it before `rove reset`.
