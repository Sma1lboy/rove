---
"@sma1lboy/rove": patch
---

[cli][daemon] Codex no longer asks about every new folder after a Rove process died while saving its trust list. Sessions that start at the same moment wait less for each other, and `~/.rove/client.log` says when a folder could not be trusted.
