---
"@sma1lboy/rove": patch
---

[cli] `rove` called from inside an engine session now starts on Bun directly instead of going through the Node launcher first, so each call uses about 28 ms less CPU. If that Bun or install is gone, it falls back to the usual `rove`.
