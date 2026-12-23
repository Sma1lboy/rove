---
"@sma1lboy/rove": patch
---

[cli][tui] `verify`, `publish`, `integrate`, `sync`, `land --verify`, `session-move` and `delete --delete-remote` now refuse a session of an `ssh://` project and name the computer its code is on. When a repository sat at the same path on this computer, `publish` pushed its branch, `sync` merged into it, and `verify` and `land --verify` reviewed it instead of the session's code. The sidebar no longer offers to abort a merge or rebase paused in that other repository, a document is not exported into it, and `delete --delete-branch` checks on the ssh computer whether the branch is gone.
