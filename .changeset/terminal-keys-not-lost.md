---
"@sma1lboy/rove": patch
---

[web] Keys typed into a terminal while the page was reconnecting are no longer lost. They are sent once the connection is back, never twice, and when Rove cannot tell whether they arrived they stay above the terminal with Send and Discard. A failed action while disconnected now says "Not connected" instead of a raw error
