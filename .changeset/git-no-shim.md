---
"@sma1lboy/rove": patch
---

[daemon] On macOS the daemon's worktree status and PR checks skip the `/usr/bin/git` launcher and run Xcode's git directly, which cuts the CPU of each call by more than half. A git you put earlier on `PATH`, such as Homebrew's, is still the one used.
