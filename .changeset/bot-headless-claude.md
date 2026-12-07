---
"@sma1lboy/rove": patch
---

[web] [cli] Bots are in beta. A bot runs its engine without the terminal screen, so Chat gets the reply, tool calls and questions as data: text comes in as it is written, a question shows as a card with buttons, and the mode chip and Stop talk to the session directly. Claude Code, Codex and Antigravity can run this way, and the button in a bot's message box switches between them and lists the chosen engine's models. Switching engine starts that engine's own conversation; `SOUL.md` and `MEMORY.md` stay.

[web] Settings → Engines has a **Claude bots** group: an endpoint, a key and a model. Fill it in and Claude bots send their requests there; leave the address empty and they use the account Claude Code is signed in to. Codex and Antigravity bots use their own sign-in.

[web] `/clear` in a bot's chat empties the conversation and the bot says what it kept. A bot's words rise in as they arrive, and a message you send flies up from the message box.

[cli] `rove api interrupt` works on a custom engine that speaks a built-in engine's protocol. Before, it failed with "has not declared how it is interrupted".
