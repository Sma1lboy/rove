---
"@sma1lboy/rove": patch
---

[cli] A Claude bot in a group can look up the group and its history, call another bot in, use the board, post files and images it made, start a session and check on it, with `rove api group-*`. Bots write `MEMORY.md` through `rove api memory-add` and `memory-save`, so a group and the private chat no longer overwrite each other.
