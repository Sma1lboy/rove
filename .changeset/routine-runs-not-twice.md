---
"@sma1lboy/rove": patch
---

[daemon] One failed check starts a routine once. A pull request published with `rove api publish`, or listed by several sessions, no longer starts two agents, and neither does running the checks of the same commit again. In the night the clock goes back, routines that run every hour or more often keep their pace instead of pausing for an extra hour.
