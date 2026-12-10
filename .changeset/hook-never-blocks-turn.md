---
"@sma1lboy/rove": patch
---

[cli][daemon] Rove's activity hooks no longer hold up an agent's turn. A hook now exits within 5 seconds whatever the daemon is doing; before, a daemon that did not answer cost 20 seconds per hook, and a hook whose input pipe stayed open never exited, so Claude Code waited out its own 10-minute Stop timeout. The daemon log also gets a `slow-request` line for any request that takes over 2 seconds.
