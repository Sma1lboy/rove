---
"@sma1lboy/rove": patch
---

[web] Honor DEC Mode 2026 synchronized output (`CSI ?2026h/l`, 1000ms safety deadline) and coalesce split `?25l … ?25h` redraw chunks in the Ghostty Worker, preventing torn half-drawn text lines, disappearing dividers, and stray cursor flashes during live TUI output.
