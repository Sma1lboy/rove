---
"@sma1lboy/rove": patch
---

[daemon] With many sessions open on one repository, a `git fetch` in any of them no longer makes Rove run `git status` in every other one. Rove now looks again only when a session's own branch, its base branch or its files' index moved. An edit to a mod's own source reloads it within about a second instead of a fifth of one
