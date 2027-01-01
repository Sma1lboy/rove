---
"@sma1lboy/rove": patch
---

[cli] `rove` and `rove <path>` without a terminal, as in a script or a pipe, print one line and exit 2. Before, they drew the terminal client into the pipe and never ended.
