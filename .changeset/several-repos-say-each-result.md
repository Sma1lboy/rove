---
"@sma1lboy/rove": patch
---

[tui] Push & open PR now works for a session that has several repositories on another machine; before, it was refused. Rove says how many were pushed, and when one was not, which one and why. Landing or syncing several repositories also names the one that failed.
[web] Landing several repositories names all of them, a failed sync names the repository, and Commit and Create PR ask the agent to cover every repository of the session.
[cli] `rove api land` pushes every repository of a session on another machine, and `land` and `sync` errors name the repository that failed.
