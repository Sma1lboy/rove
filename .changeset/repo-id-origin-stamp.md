---
"@sma1lboy/rove": patch
---

[daemon] Restarting the daemon no longer runs git for a project just because its git config was rewritten, for example by a `git push -u`. The saved project id now goes stale only when the project's `origin` changes.
