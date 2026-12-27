---
"@sma1lboy/rove": patch
---

[cli] [daemon] Rove stops a Daytona sandbox an hour after a session last worked in it, instead of keeping it running for as long as it is connected. A stopped sandbox keeps its files for a day: send its session a message to start it again.
