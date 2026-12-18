---
"@sma1lboy/rove": patch
---

[web] A bot's chat no longer fills with its own half-hourly checks. A turn the bot started on its own schedule (or a check-in) that ended with nothing to say leaves no tool rows, thinking or time in the chat. Turns where it said something, stopped on an error, or are still running show as before, and loading earlier messages keeps going past a page of such turns.
