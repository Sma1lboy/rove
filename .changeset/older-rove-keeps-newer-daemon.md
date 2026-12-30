---
"@sma1lboy/rove": patch
---

[daemon][cli] With two versions of Rove on one computer, the older one's `rove daemon restart` no longer takes the daemon down to its version. The daemon starts again on the newer one, and an already published older `rove` is refused. To go down on purpose, run `rove update <version>`, which now moves the daemon as well, or `rove daemon restart --force`. When a restart fails, the terminal UI and the web client say why.
