---
"@sma1lboy/rove": patch
---

[cli] Claude Code, Codex and the other engines wait less for Rove at the start and end of every turn: in a Rove session each hook now takes about 11 ms instead of 58 ms and starts no Bun process. A turn that ends while Rove's daemon is restarting shows as finished once the daemon is back. This needs zsh; Windows and machines without it work as before.
