---
"@sma1lboy/rove": patch
---

[tui] Store packed RGBA channels inline in OpenTUI with lazy `Uint16Array` materialization and allocation-free hex parsing, reducing per-frame color allocation and GC pressure.
