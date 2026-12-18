---
"@sma1lboy/rove": patch
---

[web] Codex and Antigravity bots now get the same quiet chat as Claude ones. A turn the owner did not start (a check-in, a routine, a message from another session, Claude finishing a background task, a Codex goal or Antigravity waking itself) that ends in `[quiet]` leaves nothing in the chat, even when the bot said what it was about to do first. Scrolling up through a run of such turns now reaches the older messages without the one being read jumping.
