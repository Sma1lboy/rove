---
"@sma1lboy/rove": patch
---

[cli] `rove api bot-rename --name NAME` renames a bot everywhere its name shows: the bots list, its sidebar row and session title, its `AGENTS.md`, the first line of `SOUL.md` and its check-in routine. A bot can run it from its own session when you ask it to pick or change its name (`--id` defaults to itself and can name no other bot); `update --title` from a bot's own session is still refused and now points at `bot-rename`.
