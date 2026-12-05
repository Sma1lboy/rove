---
"@sma1lboy/rove": patch
---

[cli] Pin `@typescript/native-preview` (`tsgo`) at `7.0.0-dev.20260707.2` and run it in parallel with `tsc --incremental` inside `pre-pr`, failing if either fails and logging any diagnostic divergence to `.scratch/tsgo-divergence.log`.
