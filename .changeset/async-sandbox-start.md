---
"@sma1lboy/rove": patch
---

[web][daemon] Start session in a new E2B sandbox, or with a clone on another machine, no longer holds the composer: the session waits under Starting with each step on its page, turns into the session when it is ready, and a failed start stays with the reason, Retry and Remove. The daemon keeps these rows, so a reload shows them.
