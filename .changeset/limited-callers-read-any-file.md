---
"@sma1lboy/rove": patch
---

[cli][daemon] An MCP client in `readonly` or `standard` mode can read, list and search any file your account can read, on other machines too, and so can another machine after `rove machine inbound deny terminals`. Neither can read or write git folders, and `worktree-write` still saves only inside the task's worktree. Files you open yourself are not affected.
