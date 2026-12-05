---
"@sma1lboy/rove": patch
---

[daemon] On macOS the daemon's worktree status and PR checks skip the `/usr/bin/git` launcher and run Xcode's git directly, which cuts the CPU of each call by more than half. A git you put earlier on `PATH`, such as Homebrew's, is still the one used.

[daemon][tui][web] When the daemon starts and works out each worktree's change counts, it now sends them to clients in one batch every 250 ms instead of about 20 full updates a second, so the sidebar stops redrawing all of its rows the whole time.
