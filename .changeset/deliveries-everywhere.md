---
"@sma1lboy/rove": patch
---

[cli] `rove api deliveries` works without `--task-id`: one call returns the deliveries of every session, archived ones included, each with its session id. `--since-days 1` keeps the last 24 hours, `--limit` caps the list (200 unless you say otherwise), and the reply says how many there were and whether some were left out. A machine whose Rove is too old answers that it is too old.
