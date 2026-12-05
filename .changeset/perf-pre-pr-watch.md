---
"@sma1lboy/rove": patch
---

[cli] `pre-pr --watch` reruns the checks in the background after each edit, so the next `pre-pr` finds them cached; a result is kept only if no file changed while it ran.
