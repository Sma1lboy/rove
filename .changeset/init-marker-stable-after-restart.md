---
"@sma1lboy/rove": patch
---

[daemon] Reopening a session after a restart no longer runs `.rove/init.sh` again in a worktree that was already set up. If Rove couldn't read the worktree's `.git` when init finished (for example, without Full Disk Access), it saved the "done" mark under a different name than the one it checks later, so after a restart it reran the submodule clone and `bun install`.
