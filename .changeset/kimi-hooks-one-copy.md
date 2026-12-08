---
"@sma1lboy/rove": patch
---

[cli] Kimi Code's `config.toml` keeps one copy of Rove's hooks. When another tool rewrote the file, Rove stopped recognising its own block and added a new copy on every start; the next start now removes the extra copies.
