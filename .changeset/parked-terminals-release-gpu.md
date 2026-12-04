---
"@sma1lboy/rove": patch
---

[web] A terminal you switched away from no longer keeps a WebGL context and its canvas in GPU memory. Only terminals on screen hold one, so a long session with many sessions visited stays clear of the browser's context limit.
