---
"@sma1lboy/rove": patch
---

[web][cli] `rove api panel-show --path` shows any page or file on the computer by its absolute path, also one in a temp folder, so an agent no longer has to copy a report into its worktree first. Callers limited to a worktree stay inside it.
