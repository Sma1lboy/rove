---
"@sma1lboy/rove": patch
---

[daemon] A folder where someone ran `git init` but has not committed yet no longer stops a session's checkpoints, or the copy Rove keeps of unsaved work when it force-removes a worktree. That folder is skipped and named; everything else is saved.
