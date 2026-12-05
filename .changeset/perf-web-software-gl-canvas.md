---
"@sma1lboy/rove": patch
---

[web] On a computer without a usable GPU, switching between sessions no longer stalls the page: terminals draw with the canvas renderer there instead of software WebGL, which spent 50–90 ms creating a context on every switch.
