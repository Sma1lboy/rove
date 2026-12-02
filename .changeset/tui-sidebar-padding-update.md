---
"@sma1lboy/rove": patch
---

[tui] The sidebar's update chip (`↑ 0.9.x`) no longer overflows across the workspace border when the rail is narrow: it wraps onto a second right-aligned line inside the header, and every row in the rail (including `New task`, project headers, task status marks, quota bars and `Settings`) now shares one consistent single-cell right margin with long project names truncated cleanly with an ellipsis.
