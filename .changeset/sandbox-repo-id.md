---
"@sma1lboy/rove": patch
---

[web] Starting a session in a new E2B sandbox on a repo that is not on this computer (typed as `owner/name` or a URL) works. It failed with "repo must be an absolute path", after cloning the repo here for nothing; the sandbox now fetches it itself.
