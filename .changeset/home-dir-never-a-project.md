---
"@sma1lboy/rove": patch
---

[tui][web][cli] The home directory is never a workspace. A session opened in `~` always lists in Ungrouped, older ones move there on the next daemon start with their tabs and engines kept, and a saved `~` project is dropped. Moving a session to `~`, moving a home session into a workspace, and `rove api add --repo ~` are refused with `HOME_NOT_A_PROJECT`, even when `~` is a git repository.
