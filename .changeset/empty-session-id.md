---
"@sma1lboy/rove": patch
---

[api] `rove api send --task-id "$ID"` with an unset `$ID` is refused and says what to pass. Before, the message went to whichever session was active. The same holds for an empty `--task-ids`, `--group` and `--tab`, on every command.
