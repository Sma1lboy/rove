---
"@sma1lboy/rove": patch
---

[web] Rove Desktop's native terminal on macOS takes input from an input method again: a pinyin composition commits its word instead of leaving the underlined letters stuck on the prompt, and text the system inserts without a composition (full-width punctuation, the emoji picker) reaches the session. `desktop.log` now says whether each native terminal attached to the local PTY host directly or went through the bridge, and why.
