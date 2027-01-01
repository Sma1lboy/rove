---
"@sma1lboy/rove": patch
---

[api] `rove api send` without `--task-id`, from a session Rove cannot confirm, is refused and names the session to answer. Before, the message went to whichever session was active.
