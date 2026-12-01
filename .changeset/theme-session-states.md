---
"@sma1lboy/rove": patch
---

[web] A theme package's status filter counts sessions in four states (`needs`, `working`, `ready`, `idle`) that add up to the list, and each row and session carries the `state` it counts in, so a filter and the rows under it agree. `session.header` also gets `views`, Rove's own views of the session with their titles. The `zen` example package is redrawn on them: its filter counts match its rows, its footer shows only the open session's engine quota, and its garden counts sessions by the same four states.
