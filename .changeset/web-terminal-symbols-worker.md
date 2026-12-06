---
"@sma1lboy/rove": patch
---

[web] On Linux and Windows the terminal's marks such as the record dot and the pause sign are drawn in one color again, not as colored emoji squares. The bundled symbol font was loaded for the page and never reached the default terminal, which draws on its own thread.
