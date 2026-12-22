---
"@sma1lboy/rove": patch
---

[tui][cli] Search finds Codex and Antigravity conversations again. The command palette missed those without a recorded session, and `rove api search` could return nothing on machines with many Antigravity sessions because matching them used up its time. A search now takes 0.5 to 1.5 seconds instead of 5.
