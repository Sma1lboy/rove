# ADR 0014c — Daemon channels, client backpressure, collectors, and cwd matching

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-daemon/src/daemon/channels*.ts`, `checkpoint-*.ts`, `child-contracts.ts`, `client-*.ts`, `collectors.ts`, `context-usage-collector.ts`, `contracts.ts`, `crash-log.ts`, and `cwd-task.ts` define push-channel rules, per-client backpressure, collector gating, checkpoint serialization, crash handling, and cwd-to-task attribution. These rules were comments in that code until ADR 0004 moved them here. Wire framing lives in [`docs/design/daemon.md`](../design/daemon.md), shared state and the machine hub live in [`docs/design/daemon-owned-state.md`](../design/daemon-owned-state.md), and kitty graphics forwarding lives in [`docs/design/kitty-graphics-plugin-path.md`](../design/kitty-graphics-plugin-path.md).

## Decision

### Push channels and per-client backpressure (`channels.ts`, `channels-events.ts`, `client-connection.ts`, `client-writer.ts`)

1. `CHANNEL_NAMES` (`channels.ts`) is compile-checked in both directions against `DAEMON_CHANNELS` (`@sma1lboy/rove-plugin-sdk`) and `ChannelPayloads` so the daemon and plugin SDK never drift. `issue.snapshot` stays in `ChannelPayloads` as public plugin API despite having no in-repo subscriber, gated on `hasSubscribersFor`.
2. `normalizeChannelFilter` (`channels.ts`) treats missing, non-array, empty, or all-unknown channel lists as `null` (subscribe-all, for back-compat) and drops unknown names silently (for forward-compat). `daemon.stopping` is not a channel and bypasses channel filters so every subscriber learns when the daemon shuts down.
3. Event channels (`channels-events.ts`) replay only their last item on the bus, so every event payload carries `at` as a consumer-side dedupe key. `usage.context` is separate from `usage.snapshot` because producers and cadences differ and one last-value slot would clobber the other's replay; `graphics.write` is unfiltered by task because a terminal not showing the tab still stores the image until those cells appear.
4. `worktree.changes` (`channels.ts`) reports an `unreadable` list alongside `changes` because an absent entry reads as clean in the sidebar, which would mislead a user checking before deletion. `AdoptableWorktree.dirty` (`contracts.ts`) is `boolean | null` for the same reason, and `behind`/`ahead` are absent rather than `0` when no base ref resolves.
5. `task.jobs` publishers must emit a terminal `done` or `error` phase even on throw so attached panes never pin a progress indicator. `ui-prefs` leaves `theme` as `null` when unset because the daemon has no theme registry and must not hold a drifting copy of the TUI's default.
6. `ClientState` (`client-connection.ts`) separates `subscribed` from `holdsLifetime`: only `role: "gui"` subscribers hold daemon lifetime, while `role: "pane"` helpers receive broadcasts without keeping the daemon alive. `cellPixelSize` stays `null` if a terminal declines to report it so `graphics.write` refuses rather than guessing.
7. `broadcast` (`client-connection.ts`) serializes each broadcast once before fanning out (a 20-task `task.snapshot` is ~8.5 KB) and writes through per-client `ClientWriter` instances (`client-writer.ts`) so one stalled client cannot stall others or grow daemon heap unboundedly. `replacementKey` marks only full-channel snapshots replaceable; per-task updates, RPC responses, lifecycle events, and PTY bytes use `null` and keep strict FIFO order, and `ClientWriter.write` never discards a latest snapshot because there may never be another publish.
8. `handleClientLine` (`client-connection.ts`) returns a bare `{ message }` parse error without an Error `name` to preserve wire bytes.

### Collectors, context usage, and checkpoints (`collectors.ts`, `context-usage-collector.ts`, `checkpoint-queue.ts`, `checkpoint-contracts.ts`)

9. `startDaemonCollectors` (`collectors.ts`) gates each UI-only collector on `hasSubscribersFor` of the channel it publishes so a narrow subscriber never starts git or `gh` pollers. Unattended loops (`startQuotaResumeRunner`, `startAutoFixRunner`, `startAutomationRunner`, the delivery stall sweep, and the PR poller when an opted-in task or PR-event routine is active) stay ungated so background work runs with nobody attached.
10. `createProtocolUpgradeReporter` (`collectors.ts`) upgrades a `generic` task record only from `tab-1` (other tabs may run a hand-started or different engine) via engine-owned `runtime.resolveProtocolUpgrade`, and never touches activity claims so a sniff cannot resurrect a busy dot.
11. `gateMachineHub` (`collectors.ts`) waits `MACHINE_HUB_IDLE_MS` (15 s) after the last `machines` subscriber disconnects before stopping the hub, so a restarting TUI does not flap every remote connection.
12. `ContextUsageCollector` (`context-usage-collector.ts`) polls slowly (`DEFAULT_CONTEXT_USAGE_TICK_MS` 10 s, `CONTEXT_USAGE_MIN_INTERVAL_MS` 5 s floor, `CONTEXT_USAGE_TIMEOUT_MS` 4 s timeout, `CONTEXT_USAGE_SLOW_RETRY_MS` 60 s backoff) because occupancy moves once per turn and each read parses a transcript. `sameContextUsage` compares every field (a turn can grow totals while leaving `contextTokens` unchanged), a changed `sessionId` immediately drops and publishes removal of the old reading, and a mid-read completion checks map identity before writing back so a pruned task cannot resurrect.
13. `CheckpointQueue` (`checkpoint-queue.ts`) serializes checkpoint and rewind jobs per task because turn-complete auto-checkpoints and `checkpoint`/`rewind` verbs rewrite the same git refs and working tree. `run` isolates failures so one failed job never poisons the queue, and `schedule` runs fire-and-forget so turn-complete hook replies never wait on git.

### Contracts, crash handling, and cwd attribution (`contracts.ts`, `child-contracts.ts`, `crash-log.ts`, `cwd-task.ts`)

14. `VendorId` (`contracts.ts`) is plain `string` rather than a literal union with `(string & {})`, because a hardcoded union drifts from `rove`'s engine list and hides drift inside exhaustive switches. `AgentTurn` structurally copies `packages/rove-core/src/engine/agent-turn.ts` so the daemon never imports `rove` sources. `setWorkerReport` stays separate from `setStatus` because `setStatus` returns early on an unchanged status while reporting on an already-`done` task is ordinary.
15. `installDaemonCrashHandlers` (`crash-log.ts`) logs uncaught exceptions and unhandled rejections and keeps the daemon serving rather than letting the runtime kill it silently on a fire-and-forget rejection under `stdio: "ignore"`. It is idempotent and daemon-entry-only (never called from TUI or shared code), and `resetDaemonCrashHandlersForTest` removes only its own listeners rather than calling `removeAllListeners` (which would strip the test runner's handlers).
16. `resolvePtyOwner` (`cwd-task.ts`) resolves migrated children via `ptyAlias` ahead of any cwd guess. When only a hook `cwd` is available, `matchTaskByCwd` picks the longest matching worktree across primary and `extraRepos` (`ownerFirst` breaks ties in favor of the workspace owner, then by id, never list order), skips subdirectories of a `$HOME` directory task, and checks `crossesRepoBoundary` on the winner alone (testing strictly below the worktree root for any `.git` file or directory so a nested clone, submodule, or sandbox checkout is never billed to an outer task).
17. `tasksAtWorktreePath` (`cwd-task.ts`) matches exact paths only (owner first, including all sharers) so an untracked worktree inside a repo never matches a `dir` task at the repo root.

## Consequences

`broadcast` (`client-connection.ts`) and `ClientWriter` (`client-writer.ts`) disconnect a client whose non-replaceable queue overflows rather than letting daemon memory grow without bound.
