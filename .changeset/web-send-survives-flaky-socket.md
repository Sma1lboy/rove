---
"@sma1lboy/rove": patch
---

[web] A picture or message sent from a phone no longer fails with "connection lost": coming back to the page mid-upload no longer drops a busy socket, an upload cut off by a drop resumes after the reconnect, a message sent while reconnecting goes out once the socket is back, and a settings change on another device no longer sends iPhone Safari the uncompressed frame that makes it hang up.
