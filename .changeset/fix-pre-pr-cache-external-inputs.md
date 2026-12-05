---
"@sma1lboy/rove": patch
---

[cli] `pre-pr` cache keys now cover files outside a package that its tests or type graph read (theme examples, `scripts/update.sh`, the landing theme builder), so editing them reruns the checks that depend on them.
