---
"@sma1lboy/rove": patch
---

[tui][web] The Context panel no longer holds a request open for several seconds while Claude Code works out its breakdown: the current reading shows at once, the breakdown follows, and the last one stays up if that fails. Rove runs far fewer `gh` commands for archived sessions, merged branches and repos without a remote. Deleting a session checks for unsaved work with one `git status` instead of two, `rove api report` returns as soon as the report is saved, and a slow connection is no longer dropped for asking for the session list.
