---
"@sma1lboy/rove": patch
---

[cli][daemon] In `readonly` and `standard` mode, an MCP client can only read files inside the task's worktree again: absolute paths, `..` and links that lead outside are refused, on other machines too. A machine that has run `rove machine inbound deny terminals` now holds other machines to the same limit. Files you open yourself are not affected.
