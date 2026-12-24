---
"@sma1lboy/rove": patch
---

[daemon] Moving running sessions to a new terminal host no longer marks a working session idle or sends its queued message early.
[daemon] A queued message no longer goes in because the engine printed nothing for a while. If the turn is never reported over, the message says "Session is quiet" and has a Send now button on the web, an option in the terminal, and `rove api queue-send`.
[daemon] After a daemon restart, a new `send --queue` message waits for a turn that was already running.
[tui] Keys pressed while a session moves to a new terminal host are sent again instead of being lost.
[web] Keys pressed while a session moves to a new terminal host are sent again instead of being lost.
