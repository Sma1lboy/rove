---
"@sma1lboy/rove": patch
---

[api] `rove api delete --task-id <id> --wait` now exits 3 when the session could not be removed. Before, it exited 0, so a script went on as if the session were gone. What it prints is unchanged: `status` is `failed` and `error` says why.
