---
"@sma1lboy/rove": patch
---

[daemon] Messages to a Rove inbox now get an immediate "inbox offline" answer when the bridge has gone quiet, instead of waiting fifteen seconds and timing out. The bridge sends a heartbeat every thirty seconds to show it is still connected.
