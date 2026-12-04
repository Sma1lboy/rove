---
"@sma1lboy/rove": patch
---

[cli] [web] **Deleting a session whose E2B sandbox ran out works** — Rove checks with E2B, and when the sandbox is gone the session and its `e2b-…` machine are removed, instead of the delete being refused as an unreachable machine that needed `--force`.
