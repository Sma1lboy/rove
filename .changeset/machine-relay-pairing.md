---
"@sma1lboy/rove": patch
---

[cli][tui][web][daemon] Two computers can now share one sidebar without SSH: run `rove machine pair` on one and `rove machine add --code ABCD-1234` on the other, then type the check code shown on the second computer into the first to approve. Both connect out to the Rove relay (no public address, open port or VPN), the link is end-to-end encrypted, survives restarts and reconnects by itself, and the host decides what the other computer may do (`rove machine inbound`, now including `terminals`). See and cut off pairings with `rove machine pairs` and `rove machine revoke`. On a relay-paired machine the agent always runs there; anything that needs SSH is refused with `MACHINE_RELAY_NO_SSH`.
