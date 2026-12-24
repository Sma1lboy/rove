---
"@sma1lboy/rove": patch
---

[daemon] A session with a large file that is not committed no longer fills the disk: each turn's snapshot leaves out new files over 8 MB and holds at most 200 MB of changes. Before, every change to such a file stored a whole copy.
[web] Go back to here and Fork from here name the files that were too large to save. Going back never changes, moves or deletes them.
[web] Reading "This turn" in the Diff panel no longer stores a snapshot each time.
