---
"@sma1lboy/rove": patch
---

[tui] The terminal pane no longer redraws on its two-second title and turn checks when nothing changed. That redraw happened once after most other updates, so an idle Rove does less work at startup.
