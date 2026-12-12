---
"@sma1lboy/rove": patch
---

[web] Ctrl+C in a Codex session interrupts the turn and, pressed twice while idle, quits Codex again. Codex turns on the kitty keyboard protocol, and the web terminal was sending its Ctrl+C as a plain `c`.
