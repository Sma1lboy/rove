---
"@sma1lboy/rove": patch
---

[daemon] In a project on another computer over SSH, saving a checkpoint takes 6 trips to that computer instead of 26, and going back takes 30 instead of 99, so both wait much less on a slow connection.
