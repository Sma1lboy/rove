---
"@sma1lboy/rove": patch
---

[web] Optimize `DitherWave` animation using precomputed cell distances, a 360-entry RGBA LUT, and single-call `ImageData` writes, and skip mounting the overlay canvas on non-fresh sessions.
