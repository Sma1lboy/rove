---
"@sma1lboy/rove": patch
---

[web][tui] Picking a model or effort for a running session or bot now simply switches it, with no button to press. While it is answering, the new choice starts with the next answer. If the session left commands running, such as a dev server, the old choice keeps answering until they end. If the new choice does not work, the old one comes back and a message says so. In the terminal app, `enter` on your choice does the same.
