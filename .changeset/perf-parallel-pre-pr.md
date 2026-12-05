---
"@sma1lboy/rove": patch
---

[cli] Run independent `pre-pr` gates, `git fetch`, typecheck, and fast-tier suites in parallel and skip rebuilding `rove-plugin-sdk` when its outputs are already fresher than its sources.
