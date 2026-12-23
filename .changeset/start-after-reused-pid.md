---
"@sma1lboy/rove": patch
---

[cli][daemon] Rove starts again after a crash or a reboot when another program has since been given the old daemon's process number. Before, it refused with "already served by the daemon" until `~/.rove/daemon.owner` was deleted by hand.
