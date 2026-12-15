---
"@sma1lboy/rove": patch
---

[web][ios][android][tui] A bot keeps the permission mode you picked for it. After you switched a bot from Bypass permissions to asking first, its engine restarting (a crash, reopening it, a new message after it stopped) put it back on Bypass permissions and it ran the next command without asking. It now starts in the mode you picked, before the first message. If the choice cannot be saved the mode does not change and the chat says so; if a saved choice cannot be read the bot asks before each step.
