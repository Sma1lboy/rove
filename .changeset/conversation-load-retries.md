---
"@sma1lboy/rove": patch
---

[web] Opening a chat while Rove is reconnecting or its daemon is restarting no longer shows "Could not read the conversation". The page keeps loading and shows the conversation by itself once Rove answers. Only a session that no longer exists stops with an error, and a failed "Load earlier" no longer replaces the conversation with one.
