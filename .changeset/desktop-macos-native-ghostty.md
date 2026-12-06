---
"@sma1lboy/rove": patch
---

[web] Add opt-in macOS native `libghostty` terminal renderer in Rove Desktop (Settings -> General -> Terminal, default off), composited via Electron `sharedTexture` IOSurface so DOM overlays render above the terminal, with direct split control/stream Unix sockets to local `pty-host`.
