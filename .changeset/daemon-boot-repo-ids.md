---
"@sma1lboy/rove": patch
---

[daemon] The daemon answers its first request sooner after a restart: it no longer runs git once per project, one after another, before it is ready. Project ids are remembered between restarts and recomputed only when a project's git remote changes.
