---
"@sma1lboy/rove": patch
---

[cli] `--machine auto`, and a `--task-id` that isn't on this machine, give up on a registered machine that hasn't answered after 8 seconds and stop the ssh they started to it. Before, they could wait on that ssh for minutes.
