---
"@sma1lboy/rove": patch
---

[web] Scrolling in the Ghostty Worker terminal now applies sub-pixel offsets and renders the revealed top or bottom edge row inside the worker's own frame instead of shifting the canvas with main-thread CSS transforms, eliminating the one-row jump-and-snap jitter on row crossings.
