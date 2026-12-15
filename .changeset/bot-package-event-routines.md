---
"@sma1lboy/rove": patch
---

[cli][daemon] A bot package's routines can fire on events (`ci_failed`, `pr_review_requested`, `issue_opened`, `webhook`, `local`) instead of or as well as a schedule, and can set `fireOn` to start only when the precheck result changes, recovers or breaks. Their precheck runs in the bot's home, which `$ROVE_ROUTINE_DIR` names, so it still works when the bot is installed under another `--id`. The bot pages on rove.run show the events and `fireOn` too.
