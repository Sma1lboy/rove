---
"@sma1lboy/rove": patch
---

[tui][web][cli] Settings → Appearance now has a Light theme and a Dark theme instead of one Theme: pick one for each, and the mode setting decides which is on screen (`auto` swaps them as the terminal or browser changes). Both start as `claude`; if you had picked a theme before, it stays in both modes until you change one. A theme or theme package can declare `"mode": "dark"` or `"light"` to be offered only for that mode.
