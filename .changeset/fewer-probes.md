---
"@sma1lboy/rove": patch
---

[cli] `rove api inspect` and `collect` answer sooner: checking several live sessions no longer uses a slow form of `ps`, and comparing a branch with its base starts fewer git processes.
