---
"@sma1lboy/rove": patch
---

[web] [daemon] A message sent to a bot while it is working is no longer lost or left showing as queued. One sent while the bot had a question open was dropped, and one starting with a number answered the question; both now reach the bot. A message read mid-turn appears in the conversation where it was read without a refresh. Waiting messages sit in a compact list above the message box, one line each, with a small thumbnail for an attached image. The status line keeps naming the tool that is running.
