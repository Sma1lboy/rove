---
"@sma1lboy/rove": patch
---

[web] Cache `CanvasPattern` stipple tiles for `░▒▓` shade blocks (20× faster full-screen shade frames), skip blank space `fillText` calls and redundant canvas state updates, cache DOM cell measurements, and overlap WASM runtime and GPU renderer initialization inside the Ghostty Worker.
