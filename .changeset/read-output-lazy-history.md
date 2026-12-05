---
"@sma1lboy/rove": patch
---

[cli] `rove api read-output` loads only the history reader of the engine it reads instead of every engine adapter, so each call uses less CPU.
