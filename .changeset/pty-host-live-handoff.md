---
"@sma1lboy/rove": patch
---

[cli][daemon] New `rove pty-host handoff` replaces the PTY host without ending sessions: on macOS and Linux running engines move to a fresh host with the same pid, scrollback and size. If the new host fails before taking over, the old one keeps serving; Windows answers `HANDOFF_UNSUPPORTED`.
