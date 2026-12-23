---
"@sma1lboy/rove": patch
---

[cli] `rove machine exec` over SSH: when `--timeout` runs out or you press ctrl+c, the command on the other computer ends too. Before, only the connection closed and the command could go on running there.
