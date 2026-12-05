---
"@sma1lboy/rove": patch
---

[cli] Run `bun test` workspace package suites with `--parallel` inside `scripts/pre-pr.mjs` on Bun 1.4+ while preserving `bun --filter` fallback for older Bun versions such as CI's 1.3.14.
