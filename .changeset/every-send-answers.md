---
"@sma1lboy/rove": patch
---

[web] Every message to a bot now either reaches the question you were looking at or is marked as not sent. That covers the box under a bot's terminal, spoken messages, and a question that opens just as your message arrives. After Rove restarts, a message that arrived is no longer called "not sent", so you do not send it twice. Selecting the whole draft and typing over it counts as writing for the open question. An engine that is killed right after it starts is described the same way in the web, the TUI and the terminal.
