---
"@sma1lboy/rove": patch
---

[tui][web][cli] "Move session to…" on a session row now lists Ungrouped first, so a directory session that was moved into a project can go back. Only the grouping changes: the directory, tabs and running agent stay where they are. A session with no other project to move to now gets the picker instead of a "no other project" notice. From the shell it is `rove api update --no-project`.
