---
"@sma1lboy/rove": patch
---

[web] An iPhone or iPad on the public web address no longer drops and reconnects every second or so while a session is open. Safari closes a connection that gets an uncompressed message after a compressed one, so Rove now compresses every message it sends to a remote browser.

[web] Opening a session on a phone or browser paired through the relay shows the terminal again instead of a blank page. The relay uses the xterm terminal for now.
