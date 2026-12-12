---
"@sma1lboy/rove": patch
---

[web] A message sent from a phone right before switching away now still goes out: the page posts it over HTTP as it goes to the background, and a message caught by a dropped connection is sent again on reconnect instead of failing, never twice.
