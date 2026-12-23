---
"@sma1lboy/rove": patch
---

[web][cli] A session of an `ssh://` project now shows the files of that computer. Previews, tables, JSON and `rove api worktree-file` used to open whatever sat at the same path on this computer, or fail when nothing did. A large file is still read in parts. Notes you send on a file of a session on another machine no longer say the file was deleted, and `collect` counts changes and commits where the session's code is.
