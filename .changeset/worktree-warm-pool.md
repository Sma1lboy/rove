---
"@sma1lboy/rove": patch
---

[daemon][cli] New local sessions can start from a pre-warmed worktree. Rove keeps up to two spare checkouts per workspace you use (`worktree.poolSize`, `0` turns it off), switches one to the new branch when a session starts on the default base, and deletes spares after 24 hours; `worktree-reclaim` and `rove reset` remove them and `worktree-usage` reports them under `pool`.
