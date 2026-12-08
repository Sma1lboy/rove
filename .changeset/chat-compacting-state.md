---
"@sma1lboy/rove": patch
---

[web][cli] Headless Claude and Codex sessions now surface context compaction while it is running instead of looking idle or stuck. Chat shows an in-progress compacting row matching the running tool style, the live status bar and Bot panel show it is compacting, and manual `/compact` clears from the outbox once the persisted "Context compacted" divider lands.
