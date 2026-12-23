---
"@sma1lboy/rove": patch
---

[cli][daemon] MCP clients and other machines that may only use files inside a task's worktree can no longer be led out of it by swapping a folder for a link at the right moment, and can no longer read or write git folders inside the worktree, whatever they are called.
