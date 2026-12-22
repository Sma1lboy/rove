---
"@sma1lboy/rove": patch
---

[cli] Looking for worktrees to adopt no longer checks the ones that already belong to a session (9 seconds down to 1.5 in a repository with 130 worktrees). `rove api list` skips a machine as soon as Rove notices it is gone, and reconnecting to a lost machine no longer starts with a burst of retries.
