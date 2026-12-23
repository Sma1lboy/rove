---
"@sma1lboy/rove": patch
---

[cli][daemon] In `standard` mode, an MCP client can only send files that are inside the task's worktree: `--prompt-file`, `page-publish --file` and the bot and memory files no longer accept any path on the computer, and a call that names no session is refused. A machine that has run `rove machine inbound deny terminals` holds other machines to the same limit. Files you send yourself are not affected.
