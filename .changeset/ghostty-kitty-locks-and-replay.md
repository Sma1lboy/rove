---
"@sma1lboy/rove": patch
---

[web] Ghostty terminals no longer attach NumLock or CapsLock modifier bits to encoded keys (which turned Kitty-protocol Escape into `\x1b[27;129u` on Windows) and drop replayed Kitty keyboard query replies (`\x1b[?0u`) during terminal attach.
