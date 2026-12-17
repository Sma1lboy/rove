---
"@sma1lboy/rove": patch
---

[web] Switching a bot back to Claude or Magpie now counts as resumed only once the engine itself reports that session as it starts. A resume Claude refuses is rolled back instead of being shown as done until the next message failed.
