---
"@sma1lboy/rove": patch
---

[tui] Switching tasks redraws the terminal pane in one fewer React pass: the cached screen is primed together with the reattached PTY, and the recovery banner and screen listeners no longer re-send values the pane already shows.
