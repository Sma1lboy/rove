---
"@sma1lboy/rove": patch
---

[cli] The `next` channel no longer stalls while merges land faster than a build: runs queue instead of cancelling each other, and a superseded run still publishes once `next` is 30 minutes old.
