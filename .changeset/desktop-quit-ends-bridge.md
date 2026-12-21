---
"@sma1lboy/rove": patch
---

[cli] Quitting Rove Desktop now also ends the background `rove --web` it started. It used to stay running after every quit when `rove` was installed from npm. Stopping `rove` itself with `kill` no longer leaves its Bun process behind either, and a model list command that hangs, such as `omp models`, is ended after 15 seconds or when Rove exits.
