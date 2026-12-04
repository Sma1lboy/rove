---
"@sma1lboy/rove": patch
---

[web] Fix Rove Desktop preload resolution (`app.getAppPath()` instead of `__dirname`, restoring `window.roveDesktop` — native Chromium browser, Mac menu shortcuts, and native folder picker — in packaged builds), make desktop memory polling async and deferred (eliminating the ~730ms cold-start stall and ~800ms/min main-thread freeze), scale embedded browser bounds by window zoom, remove navigation detach flicker, coalesce overlay occlusion observers, guard external URLs, and keep terminal bottom scroll pinned across panel and rail resizes.
