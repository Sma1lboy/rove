---
"@sma1lboy/rove": patch
---

[cli] `pre-pr` cache keys use the merge-base with `origin/main` instead of its tip, so `main` moving no longer invalidates every cached check until you rebase onto it.
