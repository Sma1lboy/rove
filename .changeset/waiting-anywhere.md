---
"@sma1lboy/rove": patch
---

[cli][daemon][web][tui] A session that waits for you says so wherever the prompt is. A prompt in a split pane now marks the session, shows in the Inbox, which opens that pane, and tells the session that dispatched it. When one subagent asks and another finishes, the session keeps saying it needs you. Once you answer, the mark goes away without waiting for the turn to end, and a closed tab leaves no prompt behind. In Chat, two questions at once are shown one after the other, and a background agent's question stays when the main turn ends.
