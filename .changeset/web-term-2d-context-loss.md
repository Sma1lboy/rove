---
"@sma1lboy/rove": patch
---

[web] A terminal no longer stays blank, or turns into a white box with a broken-image mark, after the browser's GPU process restarts more than once: it repaints when its canvases come back and replaces them when they don't.
