---
"@sma1lboy/rove": patch
---

[cli] `rove api send --plain` now says in its help, `schema` and the MCP tool that it drops the `[ROVE PEER]` sender, so the text can appear in Web chat as your own message. The rove agent skill says which entry to use for what the chat should show (a peer message, verbatim text, or a bot's routine result) and how to check a delivery in the real chat instead of trusting `delivered: true`.
