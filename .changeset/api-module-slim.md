---
"@sma1lboy/rove": patch
---

[cli] `rove api get-task`, `send` and `read-output` load less code on each call: reading a task's tabs no longer loads the code that launches tabs, and sending no longer loads every other drive verb, the theme packages or every language pack. `get-task` uses about 20% less CPU per call.
