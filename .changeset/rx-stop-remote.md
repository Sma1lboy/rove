---
"@sma1lboy/rove": patch
---

[cli] Interrupting a command an agent runs on another machine with `rx` now ends it there too, along with everything it started. It used to keep running on that machine. Windows machines, machines without `perl`, and commands stopped while their input is still open behave as before. `rx` also works now when the login shell there is fish.
