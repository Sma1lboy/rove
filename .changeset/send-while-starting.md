---
"@sma1lboy/rove": patch
---

[cli] `rove api send` right after `add --start` no longer fails with "Rove sees no engine running". It waits up to 20 seconds for the engine to start and then sends the message once. If the engine does not start, the error says so.
