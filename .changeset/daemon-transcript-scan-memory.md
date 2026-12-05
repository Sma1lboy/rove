---
"@sma1lboy/rove": patch
---

[daemon] The daemon no longer spikes to over a gigabyte of memory when a window attaches. It now reads only the new lines of a growing session transcript instead of the whole file, and checks at most eight workspaces at a time.
