---
"@sma1lboy/rove": patch
---

[web][cli][daemon] An External messages channel can now go to a bot: each message becomes a turn in that bot's chat, marked with the channel's name. Bind one in Connectors → Inbox or with `rove inbox token add|bind --bot`. Ask a bot for a channel in its chat and it gives you a one-time link to the token, which it never sees.
