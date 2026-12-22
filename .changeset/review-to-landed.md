---
"@sma1lboy/rove": patch
---

[web] Getting from finished work to merged code takes fewer steps. Diff shows the whole branch when nothing is uncommitted, and Files and Diff have a Land button. When Rove cannot land, it names the files and the folder in the way and offers the next step: resolve conflicts, commit, or check again. The confirmation, here and in the TUI, says when the worktree stays and why. After landing you can archive the session, and clicking it no longer creates the removed worktree again. Commit, Create PR and references to files now reach the agent's input on desktop; they used to go to a hidden field. Fix failing checks sends right away everywhere, unless you have unsent text in the agent's input.
