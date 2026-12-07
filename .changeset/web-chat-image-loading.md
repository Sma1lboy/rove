---
"@sma1lboy/rove": patch
---

[web] Chat images now load starting from the current viewport and expanding outward in both directions, updating priority as you scroll. Loaded images stay cached and deduplicated across shared references, lightbox opens, and session switches, and failed loads show a clear retry tile instead of stalling on a placeholder.
