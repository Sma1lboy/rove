---
"@sma1lboy/rove": patch
---

[cli] `rove api list`, `get-task` and `send` no longer load every engine adapter and every language pack on each call, so each call uses less CPU.
