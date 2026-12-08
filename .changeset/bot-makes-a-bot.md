---
"@sma1lboy/rove": patch
---

[cli] [daemon] [web] A bot can set up another bot for you. Ask one in its chat ("make me a bot that sums up my GitHub notifications every morning"): it asks what it needs, drafts the new bot's `SOUL.md`, shows you the draft and creates the bot once you approve it. Rove refuses the command from a bot's session unless you approved that draft in Rove (`BOT_NEEDS_OWNER_OK`). `rove bot create NAME --prompt TEXT` and `rove api bot-create` now make a complete bot in one command: `--soul-file`, `--hello`, `--model` and `--look` are new. A session started by a Rove that runs from a source checkout now gets that checkout's `rove` on its PATH, and an unknown `rove api` verb says the CLI may be older than the skill that named it. In the web client the bot's chat shows "Creating the bot NAME" with a link to it, and a new bot opens into the Bots list (and closes out of it when removed) instead of appearing in one frame, on desktop and phone.
