# ADR 0017b — Daemon quota resume, scheduling, runnability, inbox, and work items

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-daemon/src/daemon/` (`quota-usage-cache.ts`, `quota-resume.ts`, `scheduled-start.ts`, `runnability*.ts`, `routine-dir.ts`, `routine-prompt.ts`, `relay-inbox.ts`, `session-pr*.ts`, `work-items.ts`, `work-item-start.ts`) owns vendor quota polling, rate-limit auto-resume, delayed starts, should-run evaluation, routine prompts, the encrypted relay inbox, session PR polling, and GitHub work items. These rules were comments in that code until ADR 0004 moved them here. Runnability rules live in [`docs/design/long-run-controls.md`](../design/long-run-controls.md), relay inbox and delayed-start behavior live in [`docs/ROUTINES.md`](../ROUTINES.md), and work-item design lives in [`docs/design/work-items.md`](../design/work-items.md).

## Decision

### Quota usage cache and rate-limit auto-resume (`quota-usage-cache.ts`, `quota-resume.ts`)

1. `QuotaUsageCache` (`quota-usage-cache.ts`) is the only caller of `runtime.quotaUsage(vendor)` and enforces a per-vendor hard floor of `MIN_FETCH_INTERVAL_MS` (60 s) plus in-flight deduplication regardless of `maxAgeMs`. Vendor usage endpoints are rate-limited, so a burst of rate-limit hooks must collapse into one fetch instead of tripping upstream limits.
2. `QuotaUsageCache.refreshIfDue` refreshes existing snapshots every `FRESH_POLL_MS` (15 min) and backs off empty or failed fetches exponentially from `RETRY_BASE_MS` (60 s) up to `FRESH_POLL_MS`. `startQuotaUsagePoller` gates on `hasSubscribers` because only the dashboard polls, and walks `runtime.vendorsWithQuotaProbe()` rather than open tasks because quota is account-level.
3. `exhaustedResetAtMs` (`quota-resume.ts`) takes the earliest future `resetsAt` only from windows with `percent >= 100`. Reading `resetsAt` from an allowed window would resume before the exhausted limit actually clears.
4. `scheduleQuotaResume` calls `cache.get(..., 0)` so a fresh limit hit bypasses snapshot age while still honoring `MIN_FETCH_INTERVAL_MS`, persists `Task.quotaResume`, and arms nothing when no usable reset exists. `quotaWaitingTasks` excludes `detail.failure === "billing"` because billing shares the `rate_limited` state but needs a human.
5. `resumeQuotaTask` acquires `InflightClaims` so concurrent callers cannot double-type, and renders the continue prompt through `quotaResumeContinuePrompt` in `task.observedLanguage` because the daemon outlives any single task's language. It types into the live engine of the tab that hit the limit (`Task.quotaResume.tabId`). If none is alive it reopens that tab's own conversation through `reopenToSend`, the path a decision's answer takes. That path starts nothing for a session that was archived, closed or quit after the limit hit, and refuses when the conversation cannot be resumed: a fresh engine has no context and burns quota redoing work. A session marked done or canceled is not reopened. A limit reported by an engine outside Rove's tabs arms nothing, because Rove cannot type to it. A wait without a `tabId` therefore comes from an older Rove: with no live engine it goes to the Inbox, and nothing is started. Archiving a task drops its wait.
   - `quotaResume.sendingAt` is on disk before the first byte is typed and is cleared after the outcome is known. A daemon that finds it set at boot cannot know whether the message landed, so it sends nothing. A `turn-start` clears the whole wait, and that is the proof that the session went on.
   - Every other failure ends in `recordInterrupted` with reason `limit`: the row keeps the state `rate_limited`, which older clients know, and gets **Continue**. The row is written before the wait is cleared, so a crash between the two repeats the row, not the message.
   - Claude Code (seen in 2.1.358, on a subscription) goes on by itself about 50 to 110 seconds after the reset, unless a message arrives first or it was closed in between. Its own message fires `turn-start`, which clears the wait; `hold` reads the wait again right before typing, so whichever comes first is the only one.
   - An engine at a menu keeps the wait and is asked about once in the Inbox. A menu met right after reopening does not count as told: an engine without hooks clears its tab's row when it reports idle on start, so the next tick checks that the row is still there.
   - Up to 0.9.359 the wait was cleared first and delivery needed a live engine, so a session whose engine had died was dropped with only a log line. An armed wait also holds the daemon open now (`keepAlive`), because without a live session it stopped itself before the reset.
6. `startQuotaResumeRunner` runs ungated on `startTicker` because resuming unwatched tasks is the point, and relies on `startTicker` treating `tickMs <= 0` as disabled so `collectors.ts` passing `0` does not spin a 1 kHz sweep.

### Delayed starts, runnability, and routine prompts (`scheduled-start.ts`, `runnability.ts`, `routine-dir.ts`, `routine-prompt.ts`)

7. `dueScheduledStarts` (`scheduled-start.ts`) treats an unparseable `scheduledStart.at` timestamp as due so a malformed schedule is cleared instead of staying stuck forever. `startScheduledStartRunner` runs ungated with `immediate: true` so overnight or missed-during-downtime starts fire without an attached client.
8. `startScheduledNow` clears `scheduledStart` and `firePendingStart` removes the `PendingStart` entry before launching the engine, so an overlapping tick or manual trigger cannot launch twice. `startScheduledNow` drops the schedule untouched if `task.prompt` is already set or `task.deletion` is active, and `firePendingStart` records the failure via `pending.fail` instead of retrying in a loop.
9. `evaluateRunnability` (`runnability.ts`) treats `isEngineMiss` deliveries (`rate-limited` or `"transient"` failure notes) as engine misses rather than unreported ticks, and treats an unknown quota reset as runnable rather than blocked so a sticky badge cannot lock out a task after `quota-resume` clears `Task.quotaResume`.
10. `routineDir` (`routine-dir.ts`) keys a projectless routine's directory by automation `id`, so renaming or rescheduling the routine never moves its working directory.
11. `sessionHoldsPrompt` (`routine-prompt.ts`) re-sends the full prompt at least every `FULL_PROMPT_EVERY_RUNS` (20) runs to cover engines that do not report compaction, and treats a pruned run history as "not held". `withRoutineRunHeader` puts the prompt text last because models follow the language of the tokens nearest their turn.
12. `fenced` (`routine-prompt.ts`) wraps untrusted external text in a random 12-hex-character tag (`randomBytes(6)`) so the sender cannot guess or forge the closing `<<<END EXTERNAL MESSAGE ...>>>` delimiter.

### Idle engines (`engine-idle-evict.ts`, `idle-evict-guards.ts`)

- A finished turn nobody has read is idle. The first version took only a tab with no activity state at all, which a live engine almost never has (`turn_complete` until someone looks, `idle` after), so nothing was ever stopped.
- Quiet time is `lastActiveAt`, kept by the PTY host and carried through a handoff. Counted in the daemon it started over with every daemon restart. A host from before this field falls back to the daemon's own count.
- `heldBy` is cheap and runs on every pass. `busyInside` reads the conversation and calls `lsof`, so it runs for at most `CHECKS_PER_PASS` engines a pass and again only after `RECHECK_MS`. `heldBy` runs once more after it, and `pty.evict` refuses when the output offset moved, so a session that got work meanwhile stays.
- `commandsRunning` answering `"unknown"` keeps the engine. Archiving asks a person in that case; here nobody is asked.
- `lostByStopping` keeps an engine whose screen or settings would not come back. Tried with a real Claude Code 2.1: a resume with no `--model` takes the current default, not the conversation's model, and `--dangerously-skip-permissions` brings a session left in plan mode back in bypass. `claudeResumeChanges` therefore needs a pinned model equal to the last answer's, no `/model` or similar in the file, and the start mode's label on screen. Restoring those settings instead would need every resume path to know the session was evicted.
- `sessionTimers` reads the whole conversation. It used to pass three words to `readHistoryWindow`'s `match`, which wants all of them in one line, so it never found a timer, here or before a bot restart.
- A program status of `working` keeps the engine even when Rove reads the turn as over: Claude Code reports "1 shell still running" that way.
- An evicted session reads as not alive and `restored` from the moment it is evicted, and an open waits for the old engine to end. Its status reports are dropped from then on: an engine that clears its status on exit would take the unread mark with it. `evicted` is saved with the frozen terminal, so after a host restart it is still not filed as restored.

### Attention inbox (`stores/attention-inbox.ts`)

`AttentionInboxStore` runs the updates that arrive while its file is being written as one batch: each sees the result of those before it, and they share one write and one publish. A failed write puts the whole batch back and rejects every update in it. Before this, marking 61 items read wrote the file and broadcast the full inbox 61 times.

### Relay inbox, session PRs, and work items (`relay-inbox.ts`, `session-pr-poll.ts`, `session-prs.ts`, `work-items.ts`, `work-item-start.ts`)

13. `RelayInboxStore` (`relay-inbox.ts`) stores the inbox address and sha256 token hashes in one `0600` JSON file, derives the inbox `id` from `agentKey` so only the key holder can serve it, and defaults envelopes without `kind` to `"agent"` only for legacy `routineId` tokens (otherwise `"notify"`). `defaultInboxDir` isolates external-message sessions in an empty directory so untrusted input starts beside no project files.
14. `sessionPrKey` (`session-pr-poll.ts`) formats schedule keys as `${taskId}::pr::${url}` so attached PRs cannot collide with branch-pass task ids or `id::extra` keys, and `pollableSessionPrs` skips `ssh://` tasks because local `gh` cannot inspect remote repos. `pollSessionPr` re-reads the task after `await ctx.run(url)` in case the task or attachment disappeared mid-poll, and writes whenever `attached.status?.lastError !== undefined` because `sameStatus` ignores `lastError`.
15. `SESSION_PR_CAP` (`session-prs.ts`) bounds attached PRs at 20 per task, dropping the oldest beyond the cap.
16. `decodeChunks` (`work-items.ts`) concatenates raw byte buffers before UTF-8 decoding because a multi-byte character split across pipe chunks otherwise decodes to replacement characters, and `runGh` resolves spawn errors into `GhResult` instead of rejecting so `classifyGhFailure` handles missing `gh` alongside non-zero exits.
17. `workItemTaskTitle` (`work-item-start.ts`) slices on Unicode code points (`[...title]`) rather than UTF-16 code units because `sanitizeTaskTitle` only strips C0 controls and a split surrogate pair would persist into `tasks.json` as `U+FFFD`.

## Consequences

- `RelayInboxStore` (`relay-inbox.ts`) keeps seen nonces in `inbox.json` under `nonces` (`"<token hash>:<nonce>"` → expiry ms), written by the save every delivery already does, so a replay is refused across a daemon restart. Entries expire after twice `MAX_SKEW_MS`, which bounds the map by the token rate limits. An `inbox.json` lost or salvaged as unreadable also loses the nonces, but it loses the tokens with them.
- `RelayInboxStore.#load` (`relay-inbox.ts`) copies an unreadable `inbox.json` aside with `salvageUnreadable` before starting from an empty store.
