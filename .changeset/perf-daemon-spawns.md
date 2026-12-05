---
"@sma1lboy/rove": patch
---

[daemon][tui] The daemon starts far fewer `git` and `gh` processes. Archived sessions no longer have their worktree changes counted, folders that aren't git checkouts are no longer re-checked every two seconds, idle worktrees are re-checked less often the longer nothing changes (at most every 10 minutes; anything that touches the index, HEAD or refs still shows within a tick), merged PRs are never polled again, and branches without an open PR are re-searched only when their HEAD moves or every 30 minutes. The sidebar no longer runs `git` every two seconds for each folder session outside a git checkout or in a linked worktree. Folders without a repo id no longer block the daemon on git every 30 seconds. With several Rove windows open, every one of them now shows the "daemon not answering" banner, not only the first.
