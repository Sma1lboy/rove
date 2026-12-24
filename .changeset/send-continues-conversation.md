---
"@sma1lboy/rove": patch
---

[cli] `rove api send` to a session that was archived and brought back, or stopped by a restart, continues its conversation instead of starting a new one. If the old conversation cannot be reopened, the reply says so and gives its id.
