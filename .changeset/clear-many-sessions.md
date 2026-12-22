---
"@sma1lboy/rove": patch
---

[web] Clearing out many sessions takes three clicks. The Sessions page has an "N merged" button that ticks every session whose pull request is merged with nothing newer in the worktree, and archiving works on sessions whose terminal is still open. Before anything happens Rove lists what goes, how many it stops, what it skips and why, and Undo brings back exactly the sessions it took. Search finds a session by pull request number or link in the command palette, the sidebar filter, the Sessions page and the terminal app, and the phone's session list has a search button. Land shows at once that it is checking the pull request.
[tui] A session whose pull request is merged with nothing newer no longer lists Land in its menu, Land says so when the pull request check is slow, and Undo after archiving leaves sessions you archived earlier where they were.
[cli] `rove api archive --dry-run` shows what archiving would stop or refuse, and `rove api unarchive --only` restores just the listed sessions. Archiving is also refused while a session holds a queued prompt or an open question, or runs a background command; `--force` overrides it.
