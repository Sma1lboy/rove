---
"@sma1lboy/rove": patch
---

[daemon] Routines no longer lose a run without telling you. A failed **Run now** leaves the next scheduled run where it was. A report that comes in just as the next run is due no longer cancels that run. Two events a few seconds apart both reach an agent, and a standing routine handles them in one session.
