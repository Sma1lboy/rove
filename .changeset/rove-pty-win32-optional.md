---
"@sma1lboy/rove": patch
---

[cli] A fresh install on macOS and Linux takes about 45 MB of disk instead of 108 MB, because node-pty, which only the Windows PTY host loads, now comes in through the Windows-only `@sma1lboy/rove-pty-win32` package. The download size is unchanged: npm and bun skip that package but still download its node-pty dependency before discarding it. `rove doctor` on macOS no longer prints a spawn-helper line when node-pty is absent.
