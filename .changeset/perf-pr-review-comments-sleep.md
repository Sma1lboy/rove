---
"@sma1lboy/rove": patch
---

[cli] Replace the 3×7s `sleep 7` wait in `packages/rove/test/daemon/pr-review-comments.test.ts` with `ROVE_RPC_TIMEOUT_MS=40` and `sleep 0.05` (matching `pr-rerun-checks.test.ts`), testing the exact same `BLOCKING_RPCS` behavior in 2s instead of 23s.
