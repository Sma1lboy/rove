---
"@sma1lboy/rove": patch
---

[cli] A bot can no longer rename itself: `rove api update --title` run inside a bot's own session is refused with `BOT_RENAME_REFUSED` and changes nothing. Renaming from the row menu, your terminal or another session works as before, and opening a bot puts its name back on a row whose title had drifted.
