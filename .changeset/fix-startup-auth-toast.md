---
"@sma1lboy/rove": patch
---

[daemon][web] Startup auth-check flickers (`OSC 7501 state=blocked:kind=auth`, as emitted by Antigravity CLI while cached credentials load) now wait 3 seconds before surfacing as `permission_needed`, and the web UI suppresses cross-task notices for sessions being opened and dismisses a session's notice toast as soon as that session is selected.
