# Usage page: local Stats tab

## What

The web usage page gets a **Stats** tab next to the existing receipt. The receipt, quota and billing views are unchanged.

- **Rove**: engine sessions with a recorded turn, turn time, and linked PRs (with the date the record starts).
- **Tokens, last 42 local days**: total, estimated USD cost, active days, share of input served from cache, a 2×21 daily heat map, a token mix bar (new input / output / cache read / cache write with shares), per-engine totals, and a per-day list. Each day row folds open to that day's engines, so a phone can see each engine on each day.
- Everything is computed and shown on this computer only.

## Design

- **Adapter layer.** `EngineRegistryEntry` gets an optional `usageLog`, declared by the engine adapter: Claude Code (`claude-code-local/usage-log.ts`), Codex (`codex-local/usage-log.ts`), π and OMP (`pi-local/usage-log.ts`, same `message.usage` fields as `history-parse.ts`), OpenCode (`opencode-local/usage-log.ts`, read-only SQLite). `engineUsageLogs()` lists them. Muse has no Rove adapter and no local logs here, so it is not supported.
- **`UsageLedger`** (`rove-core/usage-stats/ledger.ts`) scans JSONL roots incrementally: per file it keeps the byte offset, SHA-256 of the first and last 4 KiB before the offset, parser state, per-day/model counts and hashed request keys. Reads go in 1 MiB slices, the scanner yields to the event loop every 12 ms, lines without a needle are skipped without `JSON.parse`, and an unfinished last line waits for its newline. Roots are resolved through `realpath` so a symlinked config dir is read once.
- **Bridge op `usage.stats`** (`rove-bridge/src/ops/usage-stats.ts`) is new and **`localOnly`**: the bridge refuses it (`servedOp` in `ops/index.ts`, called from `server.ts`) with `LOCAL_ONLY` unless `conn.peer.local`, before the op runs, so a tunnelled or relayed page never starts a scan or receives the figures; the existing `usage.get` keeps working there. The op is not in `KEPT_OPS` and is not pushed. One scan runs at a time, is reused for 60 s, and reads `task.list` + `agentTurn.list` once per scan; the page receives only aggregates. While a scan runs the page shows `Reading engine logs… n/m files` and polls every 3 s, then every 60 s. A `LOCAL_ONLY` reply stops polling; failures use the existing `SectionPending` retry.
- **TUI reuse:** aggregation (`summarize`, `cacheShare`, `heatLevel`) lives in `rove-core/usage-stats/summary.ts`, outside the web package.

## How things are counted

- **Tokens** are four exclusive kinds: new input (no cache), output (reasoning included), cache read, cache write. Total = their sum. "Input from cache" = (cache read + cache write) / (new input + cache read + cache write): the share of all input tokens that were read from or written to the cache. It is not a cache hit rate. Active days = local days with tokens.
  - Claude: `assistant` records' `message.usage`; streamed lines of one request merge by `message.id` + `requestId`, keeping the largest value of each field. `cache_creation.ephemeral_1h_input_tokens` is the 1-hour part of the write; the rest is priced as 5-minute. A request already counted in another file (fork, resume, subagent copy) counts once, and stays counted when the first file is deleted.
  - Codex: `turn_context.model` + `event_msg.token_count`; a repeated `total_token_usage` is skipped, `last_token_usage` is preferred and the total delta used when it is missing; `cached_input_tokens` and `cache_write_input_tokens` are taken out of `input_tokens`. Forked rollouts holding the same events count once.
  - OpenCode: `message.data` with role `assistant` from every `opencode*.db` (`opencode.db`, `opencode-local.db`); rows failing `json_valid` are skipped; `input` excludes `cache.read/write`, `output + reasoning` is output; a positive recorded `cost` is used as is. Legacy `storage/message/*.json` is not read (it cannot be read incrementally).
- **Cost** is an estimate at the published API list prices as of 2026-12-15, after stripping provider prefixes (`claude/…`), date suffixes and `[1m]`. gpt-6-astra and gpt-6.3-astra past 272k prompt tokens bill the whole request at 2× input/cache and 1.5× output. Models without a price (e.g. claude-haiku-5-5, gateway aliases) are shown as "unpriced" with their token count and left out of the total; they are not counted as free. Unknown ids such as `constructor` resolve to no price (the table is a `Map`).
- **Engine sessions** = distinct `vendor + sessionId` among recorded turns (`taskId + tabId` when no session id), so worktree-only checkouts never count. **Turn time** = start to end of each recorded turn, de-duplicated by session + turn id; it includes waits and covers the daemon's latest 10,000 turns. It is not exact active time, and the page says so.
- **Linked PRs** are the `prStatus.url` and `sessionPrs` of sessions still in Rove, de-duplicated by host/repo#number. That means PRs linked to a session, not PRs Rove can prove it created.

## Privacy

- No credentials are read and nothing leaves the machine: no network, no runtime price fetch, no quota API.
- The cache (`<rove state>/usage-stats.json`, mode 0600) holds, per scanned log file: its path, size, mtime and inode, the read offset, SHA-256 digests of the bytes around it, the parser state (Codex: current model and running totals), per-day/model token counts and cost, and SHA-256-derived request keys. It holds no prompt, reply or message id text. A test writes a sentinel into the prompt text and message id and checks that it is not in the cache, plain or base64/hex.

## Tests

- `packages/rove/test/usage-stats/ledger.test.ts`: streaming merge across appends; half-written line; same-length rewrite with a new mtime; a same-length rewrite in the middle of a long file; fork counted once and kept after the source is deleted; symlinked root read once; local-day split at midnight, window start cutoff and future-dated entries left out; cache privacy sentinel; Codex repeated totals, delta fallback, cache carve-out, duplicate rollout.
- `packages/rove/test/usage-stats/prices-and-sources.test.ts`: prefix/date/suffix keys, `constructor` → no price, per-kind rates and 1-hour writes, gpt-6-astra and gpt-6.3-astra long-context tier at the 272k boundary, recorded cost wins; OpenCode two DB files with a broken row, a user row and an old row; π `message.usage`; session/turn de-duplication and PR keys.
- `packages/rove-bridge/test/usage-stats-local.test.ts`: a tunnelled peer gets `LOCAL_ONLY` and the op never runs, while `usage.get` still answers; a local peer gets the result.
- Mutation checks: dropping the fork re-scan, the same-length rewrite check, the future-date bound, the gpt-6-astra tier, or the `localOnly` gate each turns a test red.
- Phone path in Chromium at 390 from the start: Settings → usage chip → Open usage → Stats → open a day row; `aria-expanded` turns true and nothing runs past the viewport.

## Reconciliation with ccusage

`ccusage@20.1.3 claude daily --offline --mode calculate --since 20261208 --until 20261214` (telemetry off via `DO_NOT_TRACK=1`), compared with this ledger over the same seven local days on one machine's Claude Code logs. Only relative figures here:

| | new input | output | cache read | cache write | total |
| --- | --- | --- | --- | --- | --- |
| ledger vs ccusage | −0.44% | −0.41% | −0.43% | −1.53% | −0.45% |

Two of the seven days match exactly. The gap comes from 4 sessions where the same `message.id` is logged again on non-adjacent lines without a `requestId` (same usage each time, different `uuid`). The ledger counts that request once, while ccusage counts some of those lines again. One subagent file is counted by the ledger and not by ccusage. Dedup variants (by `id+requestId`, `id+usage`, per file) give the same ledger totals, so the difference is in which repeated lines count, not in parsing. Cost differs by about 1% for the same reason, plus models ccusage prices that this table leaves unpriced. Codex and OpenCode were not reconciled against an external report.

Performance on that machine (~7.8 GB, 2,875 JSONL files in the window): first scan 8.8 s with the event loop never blocked for more than 7 ms, rescan 0.27 s, cache 4 MB.

## Limits

- 42 days only; older days are dropped from the cache.
- Turn time and engine sessions come from the daemon's turn store (10k cap), not from engine logs.
- Gemini, Copilot, Kimi, Cursor, Muse and other engines are not counted; the scope line on the page names the engines that are.
- Prices are a static table; a model released later stays unpriced until the table is updated.

## Sources

- Anthropic pricing: https://platform.claude.com/docs/en/about-claude/pricing
- OpenAI pricing: https://developers.openai.com/api/docs/pricing , https://developers.openai.com/api/docs/models/gpt-6-astra , https://developers.openai.com/api/docs/models/gpt-6.3-astra
- Claude Code cost reporting: https://code.claude.com/docs/en/costs
- ccusage cost modes: https://ccusage.com/guide/cost-modes ; Codex parser: https://github.com/ccusage/ccusage/blob/main/rust/adapters/codex/src/parser/usage.rs
- Orca stats (reference for definitions, not copied): https://github.com/stablyai/orca/tree/f571e1723b0d665b66048c2ce8128e1c2630f851/src/main , https://github.com/stablyai/orca/blob/f571e1723b0d665b66048c2ce8128e1c2630f851/src/renderer/src/components/stats/usage-overview-model.ts

## Evidence

Reused: `Tabs` (`ui/tabs.tsx`), `Button variant="row"` + `Chevron` + `Fold` (same pattern as the quota accounts in `usage-quota.tsx`), `SectionPending` / `Stale` (`ui/stale.tsx`), the `USG_*` recipes in `ui/usage.ts`, `compactTokens`, `formatDuration`, `useRemembered`, `useReload`. Extracted on second use: `UsageRule` and `UsageLine` (`ui/usage-parts.tsx`), now used by both the receipt and the Stats tab. The read-only SQLite opener moved from `bob-local/db.ts` to `engine/sqlite-readonly.ts` and is shared by Bob and OpenCode.

Outside web: `rove-core` (adapters, ledger, prices, summary, `compactTokens` gains `B`), `rove-bridge` (op + `localOnly` gate), docs (`GUIDE-USAGE-LIMIT.md`, ADR 0008b item 27).

All screenshots use the demo (`demo.html?bots`) with made-up data.
