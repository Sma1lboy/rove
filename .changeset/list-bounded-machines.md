---
"@sma1lboy/rove": patch
---

[cli] `rove api list` asks your other machines at the same time and gives each 8 seconds, instead of waiting on them one after another with no limit. A machine that does not answer is named in `unreachableMachines`, so a sleeping machine no longer hangs the list for minutes.
