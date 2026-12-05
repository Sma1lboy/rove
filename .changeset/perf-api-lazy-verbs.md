---
"@sma1lboy/rove": patch
---

[cli] Lazy-load `rove api` verb handlers, runtime, schema, and machine-forwarding modules per invocation instead of eagerly importing all 100 verbs on startup.
