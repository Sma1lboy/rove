---
"@sma1lboy/rove": patch
---

[cli][daemon] An agent can now write a short JavaScript workflow and run it with `rove api workflow-run`: write, review, send back, hand over to another engine, or the same steps over a list. Every step is a session you can open, one result comes back at the end, and a run continues after a daemon restart. `workflow-status`, `workflow-stop` and `workflow-resume` follow, stop and continue it
