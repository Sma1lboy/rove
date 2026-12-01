---
"@sma1lboy/rove": patch
---

[web] Refreshing the browser now picks up newly installed engine CLIs (such as `agy`) without restarting `rove --web`, by expiring in-process engine detection caches and re-probing on new bridge connections.
