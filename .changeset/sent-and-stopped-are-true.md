---
"@sma1lboy/rove": patch
---

[tui] For a session on another computer, changing the engine or branch, reordering it and re-running checks now happen on that computer; before, they failed with "task not found" or answered for this one. The engine picker lists the engines installed there, and menu items that only work on that computer are gone from the menu. `F5` reconnects its terminal instead of ending the process there and opening a shell here, and a dropped connection is no longer shown as "process exited". Mentioning a file or creating a PR can no longer type into the session you had open before.

`rove api send` and `interrupt` no longer report success when the session ended first. If a message was typed but Enter failed, Rove says it is still in the input box, so you don't send it twice.
