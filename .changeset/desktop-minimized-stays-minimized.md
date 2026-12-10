---
"@sma1lboy/rove": patch
---

[web] On Windows, a Rove Desktop window minimized within 5 seconds of launch now stays minimized. A fallback `show()` used to fire 5 seconds after launch even when the window was already up, and on Windows that restored the window and took focus.
