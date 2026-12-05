---
"@sma1lboy/rove": patch
---

[tui] Eliminate per-chunk typed-array and UTF-8 allocations in OpenTUI's `encodeStyledText` and `contextBufferColor` hot paths by reusing scratch buffers and fast-pathing ASCII encoding.
