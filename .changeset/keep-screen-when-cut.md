---
"@sma1lboy/rove": patch
---

[web] When the connection to Rove drops, the page stays. Before, it could turn into the browser's "site can't be reached" page if a part of Rove's own code was still to load; now it reloads by itself once Rove answers again. An open recording or sound also stays on screen when its file changes at that moment.
