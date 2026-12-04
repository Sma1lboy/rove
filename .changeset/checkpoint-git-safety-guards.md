---
"@sma1lboy/rove": patch
---

[cli][daemon] Checkpoint and rewind now refuse to touch a directory that isn't its work tree's root, a work tree mid-rebase/merge/cherry-pick/revert/bisect, or an index with unresolved conflicts. Temp index files left behind by a crash are removed after an hour.
