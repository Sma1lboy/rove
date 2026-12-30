---
"@sma1lboy/rove": patch
---

[daemon][tui][web] With several versions of Rove on one computer, the newest one now runs in the background without a word. Open a newer `rove`, `rove --web` or Rove Desktop and the background service moves to that version once nothing is in flight; running sessions keep going. If the new version does not start, the previous one comes back and the window says so. An older `rove` no longer starts an old background service while a newer one is installed, and start-at-login entries follow the newest version. `npx`, a source checkout and a `rove` inside a session never move it. `rove daemon autostart on` now works a second time on macOS and on a Linux computer where Rove has never run.
