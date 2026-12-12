---
"@sma1lboy/rove": patch
---

[web] Phones stop showing "reconnecting" on a slow link: the page checks its connection far less often, one return to the page sends one check, and any data arriving counts as an answer. A connection that really died is still replaced within about 9 seconds of coming back.
