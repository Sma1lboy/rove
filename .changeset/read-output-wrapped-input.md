---
"@sma1lboy/rove": patch
---

[cli] `rove api read-output` shows a typed command whole when it was longer than the terminal is wide. It used to keep only the part after the last wrap. Letters you erased or typed over no longer show up in it, and zsh's first letter is no longer doubled (`eecho`). The last lines Rove keeps of a session that ended are fixed too.
