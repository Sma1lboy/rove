---
"@sma1lboy/rove": patch
---

[web][tui][cli] "Move session to… → Ungrouped" (and `rove api update --no-project`) now works for a directory session that has worktree sessions under it, archived ones included. Before, any worktree child refused the whole move with `TASK_NOT_MOVABLE`. The children come along under the parent and keep the repo that cut their worktree, so delete and land still run there; only the moved session itself must be a directory session.
