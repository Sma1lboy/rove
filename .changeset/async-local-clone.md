---
"@sma1lboy/rove": patch
---

[web][daemon] Start session with a repo that is not on this computer no longer holds the composer while it clones: the session waits under Starting with git's progress, starts by itself with the first message once the clone is done, and a failed clone stays with a short cause over git's output, Retry and Remove. Remove stops the clone and leaves no folder behind, and a daemon restart picks an unfinished clone up again.
