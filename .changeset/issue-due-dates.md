---
"@sma1lboy/rove": patch
---

[tui][cli] Stories can carry a due date: set it with `rove api issue-create --due` or `issue-update --due` (`none` clears it), Kanban cards and the story header show it in the warning color on the day and the error color once it has passed, and `rove api issue-list --overdue` lists the unfinished ones that are late.
