---
"@sma1lboy/rove": patch
---

[tui] Renaming, pinning, archiving and deleting a session on another computer now happen on that computer. Before, they failed with "task not found", and delete closed the session's tabs here while it kept running there. If that computer refuses or does not answer, a dialog says why.
[web] [tui] [cli] When Rove on the other computer is too old for an action, Rove says so instead of "unknown verb". If that computer stops responding midway, Rove says after about 35 seconds that the action may or may not have happened, instead of waiting forever.
[web] [tui] Pushing from a computer with an older Rove no longer counts as a success when Rove cannot check whether the session has other repositories. It names the one it pushed and says to check the rest there.
