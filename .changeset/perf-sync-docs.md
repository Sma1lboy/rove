---
"@sma1lboy/rove": patch
---

[cli] Replace ~95 serial `git log` spawns in `packages/rove-docs/scripts/sync-docs.mjs` with a single bounded streaming `git log` pass (with parallel fallback for older files) and run docs sync once via `beforeAll` in `package-distribution.test.ts`.
