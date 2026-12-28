---
"@sma1lboy/rove": patch
---

[web] When an engine will not start (not signed in, not installed, out of quota) and Retry fails again, the session stays marked as failed and keeps its Sign in and Retry buttons; before, it turned idle and the buttons were gone until you reloaded. Sign in, Install and Update now open under the session they belong to, named after the command. A session that runs out of quota in the middle of a turn offers "Continue in another engine" and "Resume now" in Chat as well as in the terminal. The line the terminal prints after a failed start no longer tells you to fix the launch command.
