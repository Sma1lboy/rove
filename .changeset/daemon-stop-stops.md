---
"@sma1lboy/rove": patch
---

[cli][daemon] `rove daemon stop` now returns only when the daemon process is really gone, and kills it if it does not finish. Before, it could say "stop requested" while the old process kept running, for example behind a routine's precheck, and no new daemon could start. A precheck cut off this way runs again when the daemon is back, and a script that was cut off is recorded as failed instead of being lost.
