---
"@sma1lboy/rove": patch
---

[web] Bots get their own group in the session list, open in Chat, and have a Bot panel: the questions waiting on you, the sessions a bot started, its routines and connectors, and `SOUL.md` / `MEMORY.md` with an edit button.

[web] The Chat message box has a toolbar: permission mode (Claude Code), engine and model, a context ring, the microphone, and Send, which becomes Stop while the engine works. `⌘ Enter` holds a message until the running turn ends and lists it above the field with edit and remove. `/` opens the engine's commands, `@` picks a file or a session. Messages have a quote button, a Latest button appears when you scroll up, and a question raised for you shows as a card above the field.

[web] Chat reads the live conversation when a page opens straight into it, and under the Ghostty terminal. Before, the hidden terminal never attached, so Chat only caught up from the saved history and choice cards did nothing.

[web] Stopping a turn from Chat no longer leaves the stopped message in Claude Code's own input, where it was glued to the front of the next message you sent.
