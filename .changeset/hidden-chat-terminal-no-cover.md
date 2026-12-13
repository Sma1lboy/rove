---
"@sma1lboy/rove": patch
---

[web] Leaving a session you read in Chat no longer flashes that session's raw terminal over the next session while it loads. The check that keeps a hidden terminal from being used as the loading cover now looks at how the session was shown this visit, not on the first visit.
