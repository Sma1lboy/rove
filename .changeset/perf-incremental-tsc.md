---
"@sma1lboy/rove": patch
---

[cli] Enable TypeScript incremental build info (`.scratch/tsc-cache/`) across workspace packages and skip rebuilding `rove-plugin-sdk` in `bun run typecheck` when its dist outputs are already fresh.
