---
"@sma1lboy/rove": patch
---

[cli][daemon] The `[ROVE REPORT]` line for a `send --expect-report` now lands in the session that sent the prompt. It used to go to the session that created the worker, so a third session asking for a report never heard back. A send from outside any Rove session still reports to the worker's dispatcher.
