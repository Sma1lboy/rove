---
"@sma1lboy/rove": patch
---

[daemon] Rove uses less CPU while sessions wait for you. A session that finished or asks for permission still has its changed-file count rechecked every 5 seconds for two minutes and whenever you have it open. After that, an edit nobody staged can take from 1 to 10 minutes to show in the count, and opening the session refreshes it
