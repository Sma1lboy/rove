---
"@sma1lboy/rove": patch
---

[cli][daemon] A bot can take existing External messages channels when you ask: `rove inbox token bind <id|name>... --bot self` binds them to it at once, several in one go, and `unbind` gives back its own. It cannot bind a channel to another bot or unbind another bot's.
