---
"@sma1lboy/rove": patch
---

[web] Refresh Rove now also restarts the web server, not only the daemon. When Rove was updated after Rove Desktop or `rove --web` started, Refresh brought the daemon up on the new build while the page's server stayed on the old one, so it always reported that the daemon did not come back on the new build.
