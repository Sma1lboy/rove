---
"@sma1lboy/rove": patch
---

[web][tui][cli] Starting a session no longer waits 15 seconds when an installed agent CLI hangs while listing its models (OpenCode does before it is set up). Rove asks such a CLI once, then leaves it alone for 15 minutes or until you open its model menu.
