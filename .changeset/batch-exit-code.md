---
"@sma1lboy/rove": patch
---

[api] `rove api batch`, and `delete`, `update`, `archive`, `unarchive` and `interrupt` on several sessions, now exit 3 when an item failed, as `add --count` does. Before, they exited 0 even when every item had failed. What they print is unchanged. A routine whose `--script` ends this way counts as failed, not skipped.
