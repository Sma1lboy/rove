---
"@sma1lboy/rove": patch
---

[cli] Agents spend fewer tokens coordinating. `rove api list` leaves out `prompt`, `prStatus` and `sessionPrs` unless you pass `--full` or name them in `--fields`. `rove api read-output --final` returns only the engine's last message. `rove api schema` gives one short line per verb, and the rove skill loads about a fifth of what it did.
