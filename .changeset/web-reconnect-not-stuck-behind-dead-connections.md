---
"@sma1lboy/rove": patch
---

[web] A phone that comes back after its connection silently died no longer stays on "Reconnecting" forever: the bridge closes each HTTP connection after its reply, so requests made while the connection was dead cannot hold the browser's connections and block the reconnect.
