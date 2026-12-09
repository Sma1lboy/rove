---
"@sma1lboy/rove": patch
---

[web][tui][daemon] Showing a hidden bot again picks up the conversation it had, and leaves its check-ins off if you had turned them off. Deleting a bot also deletes the routines that deliver into its chat (they are kept in `routines.json` in its trash folder), so none of them fails every day afterwards. The bot panel lists its check-in under Routines with a switch, and the list follows routines the bot adds, changes or deletes. A check-in skipped because the bot was busy or waiting on you is recorded as skipped, not ran.
