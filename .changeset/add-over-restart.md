---
"@sma1lboy/rove": patch
---

[api] A `rove api` command that is running while Rove's daemon restarts, as on an update, waits for the new one and finishes. Before, `rove api add` could fail with "daemon connection closed" and leave a session without files in the sidebar.
