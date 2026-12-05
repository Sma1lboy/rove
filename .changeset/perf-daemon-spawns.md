---
"@sma1lboy/rove": patch
---

[daemon][cli] The daemon starts far fewer `git` and `gh` processes. Archived sessions no longer have their worktree changes counted, folders that aren't git checkouts are no longer re-checked every two seconds, idle worktrees are re-checked less often the longer nothing changes (at most every 10 minutes; anything that touches the index, HEAD or refs still shows within a tick), merged PRs are never polled again, and branches without an open PR are re-searched only when their HEAD moves or every 30 minutes. A client that finds the daemon slow to answer no longer kills and replaces it; it reports the problem and leaves `rove daemon restart` to you.
