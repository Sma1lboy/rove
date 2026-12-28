---
"@sma1lboy/rove": patch
---

[web][cli] If the first engine exits before answering, “Continue in another engine” and `rove api send --replace --reviewed-handoff` now start the engine you picked in the same tab. Chat and `read-output` follow the new engine’s conversation when you reopen the session.
