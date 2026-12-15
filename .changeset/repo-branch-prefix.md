---
"@sma1lboy/rove": patch
---

[daemon][cli] Commit one line to `.rove/branch-prefix` (for example `jc/`) and every branch Rove names in that repo starts with it, as in `jc/feat/add-login-flow`; the repo's `feat/`/`fix/` convention still applies after the prefix, and `rove repo show` prints the prefix in use.
