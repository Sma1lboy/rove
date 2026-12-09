---
"@sma1lboy/rove": patch
---

[daemon] Shell-quote bot check-in and launch command arguments so Windows install paths with backslashes survive `bash -ilc` instead of failing every check-in run with `command not found`.
