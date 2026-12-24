---
"@sma1lboy/rove": patch
---

[web] Opening a very large file and pressing Edit right away no longer stays on the loading rows. When too much was already on its way to the page, Rove dropped the next answer without a word and the page waited for good. Now nothing is dropped silently: an answer that does not fit says so, and a page that stops reading is reconnected.
