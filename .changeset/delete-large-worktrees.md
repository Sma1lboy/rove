---
"@sma1lboy/rove": patch
---

[cli] Deleting a session whose worktree holds a very large ignored folder no longer times out, and a deletion cut off by a daemon restart is finished afterwards instead of failing on the half-deleted folder. Work that is not committed is still refused, and is now checked once more right before anything is deleted. `rove api list` waits at most 3 seconds, not 8, for a computer that does not answer
