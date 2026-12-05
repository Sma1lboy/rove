---
"@sma1lboy/rove": patch
---

[tui][web] Streaming engine output costs much less CPU: the PTY host merges a burst of small writes into one terminal update every 16 ms instead of sending each one on its own, so the TUI and web terminal wake up about 9 times less often for the same output. Typing echo and slow output still arrive immediately.
