---
"@sma1lboy/rove": patch
---

[web] Each account in the quota popover now sits in its own rounded card with `in use` highlighted, and reset-time deduplication absorbs sub-minute timestamp jitter (such as `17:00` vs `16:59`) so shared resets do not appear twice.
