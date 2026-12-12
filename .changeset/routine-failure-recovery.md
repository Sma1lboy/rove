---
"@sma1lboy/rove": patch
---

[daemon][cli] Standing routines keep their worktree when you change engines. Usage limits resume at the reported reset time. Repeated failures share one Inbox entry, retry less often and pause with a notice after four failures. Set engineFallback to let routines try another engine on the next run after a quota or startup failure.
