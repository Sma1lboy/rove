---
"@sma1lboy/rove": patch
---

[cli] When a Windows computer keeps dropping SSH connections while signing in, `rx` and `rove machine exec` now say that the account there may be locked, instead of only `Connection reset`. The Windows troubleshooting page explains how to check, and how to stop Chrome or Edge scripts from locking it.
