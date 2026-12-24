---
"@sma1lboy/rove": patch
---

[web] Opening Rove away from home, through the relay, takes about a quarter of the time on a slow connection: 7 seconds instead of 27 at 5 Mbps, 20 instead of 87 at 1.5 Mbps. The page arrives compressed, and fonts and pictures come when something uses them, without holding up what you press. A file that arrives damaged is fetched again, and if it is still wrong the page says so and offers Retry.
