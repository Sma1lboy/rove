---
"@sma1lboy/rove": patch
---

[daemon] On macOS, sessions started from Rove Desktop keep running when you move or delete the app and then quit it. Before, macOS 27 ended every session, their host and the daemon about a second after the app quit. Update Rove to get this; the app itself does not need a new download. Sessions that are already open when you update stay tied to the app until they end.
