---
"@sma1lboy/rove": patch
---

[daemon] [tui] [web] An Antigravity session that is working is no longer read as idle when its status line does not start with an "-ing" word or is cut short by a narrow terminal. Its row shows it working, and a routine or `send --if-runnable` no longer pushes a second turn into it.
