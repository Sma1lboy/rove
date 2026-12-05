---
"@sma1lboy/rove": patch
---

[tui] Opening a session whose folder no longer exists now says so, with a `[ Check again ]` button, instead of showing a blank pane while Rove retried the launch about 25 times a second, burning CPU and growing memory until the TUI was restarted.
