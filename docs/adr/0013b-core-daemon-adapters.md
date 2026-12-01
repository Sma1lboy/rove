# ADR 0013b — Core daemon adapters and caches

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove/src/core/` bridges `packages/rove-daemon` to Rove's engine, worktree, and CLI code: the base-ref and drift caches, the daemon runtime adapter, the hosted session and worktree adapters, core bootstrap, and multi-attempt round planning. These rules were comments in that code until ADR 0004 moved them here.

## Decision

### Base-ref and drift caches (`base-ref-cache.ts`, `behind-cache.ts`)

1. `resolveBaseRefCached` is the async, memoised counterpart of `branch-signals.ts`'s `spawnSync` ladder (`origin/HEAD` → `origin/main` → `origin/master` → `main` → `master` → base checkout branch), because `spawnSync` would block the daemon's 2-second poll tick.
2. `BASE_REF_TTL_MS` (5 minutes) caches both hits and "none resolves", so remote-less repos do not re-run the ladder every tick while repos that gain `origin` or rename their base recover without a daemon restart.
3. `ladderFromFiles` reads loose refs, `packed-refs`, and `commonDir/HEAD` directly from disk, falling back to `ladderFromGit` only when git directories cannot be read; without this, 19 worktrees spawned 75 `git` processes per TTL.
4. Every candidate ref must pass `sharesHistory` (`git merge-base <ref> HEAD`) so an unrelated orphan branch is never treated as a base. `resolveBaseRefCached` stores a fingerprint of `HEAD` plus each resolving candidate's SHA and renews expired entries without spawning `merge-base` when the fingerprint matches.
5. A task's `recordedBaseRef` is never cached by worktree path (two tasks can share one worktree) and keeps a `rev-parse` fallback when absent from ref files because it may be a tag or raw SHA.
6. `driftCached` in `behind-cache.ts` keys ahead/behind counts on the `(HEAD, base)` SHA pair read off disk (`readShas`), avoiding the `git rev-list` calls that accounted for 570 of 1,280 collector spawns in a 62-second idle run. An unreadable SHA always recomputes via git, and a `null` result is never cached.

### Daemon runtime adapter (`daemon-runtime.ts`)

7. `startMachineHub` and `invokeApi` load their targets via dynamic `import()` so a daemon that never serves `machines` or `api.invoke` avoids loading the machine stack and the CLI verb table.
8. `invokeApi` checks `inboundRefusal` before opening its local daemon connection whenever `route.forwarded` is true, enforcing this machine's inbound policy.
9. `titleTurnHint` resolves `sessionProtocol(vendor)` before calling `engineTitleTurnHint`, because a custom preset wrapping an engine (such as Claude) has no protocol entry under its raw vendor id and would miss working-to-rest transitions.
10. `readWorktreeChanges` computes base drift inside the same guarded run as status (inheriting dedupe, timeout, and backoff) using one `git rev-list --left-right --count` call so ahead and behind cannot straddle a commit.
11. `readEngineContextUsage` returns `undefined` when `context_tokens` is absent rather than coercing a missing count to `0`, and `checkLatestVersion` reads the stored channel on each check so Settings or CLI channel changes take effect without a restart.
12. `resolveProtocolUpgradeAndLearnPreset` both returns the task upgrade and persists the learned preset protocol; the write is idempotent because the persisted key prevents later calls from re-sniffing.

### Hosted session adapter (`daemon-session-adapter.ts`)

13. `startTaskSessionWithPromptAdapter` builds the launch with `"new-task"` intent so the prompt rides the engine's argv (with the branch-rename coda) rather than a paste racing a cold TUI. It reports `started: true` only after `awaitEngineProcess` observes the engine process, because `ensureHostedEngine` reports alive even for a `command not found` keepAlive shell.
14. When `ensureHostedEngine` reattaches to an already-live tab (`created === false && respawned !== true`), launch argv never ran, so `startTaskSessionWithPromptAdapter` pastes the prompt instead; for paste delivery or reattach, a failed paste reports `started: false`.
15. If resuming a saved conversation fails, `startTaskSessionWithPromptAdapter` kills the failed launch's shell with `wait: true` before starting a fresh session, or the retry would reattach to that dead shell.
16. `deliverPromptToLiveEngineAdapter`, `deliverPromptToLiveEngineDetailedAdapter`, and `deliverPromptToLiveEngineTabDetailedAdapter` never spawn a new session (quota-resume into a fresh session would burn quota without context) and gate on `enginePresence` rather than PTY liveness, because a keepAlive shell after engine exit would execute the prompt as shell commands. `no-engine` stays distinct from `no-session` so routines respawn instead of pasting at a shell prompt.
17. `tearDownTaskSessionAdapter` kills hosted sessions with `wait: true`, because callers remove the worktree immediately after and a still-exiting child holding `cwd` makes worktree removal fail on Windows.

### Worktree adapter, bootstrap, and rounds (`daemon-worktree-adapter.ts`, `index.ts`, `round.ts`)

18. `listWorktreeProjectsAdapter` treats unreadable `dirty: null` as not-dirty for staleness judgement while keeping `null` on the row; removal stays safe because `manager.remove` checks `dirtyPaths` uncaught and throws on unreadable trees.
19. `removeWorktreeAdapter` relies on `manager.remove` to salvage dirty files before forced removal (a force retry reuses a row captured before the dirty refusal, so new edits may exist) and records `onResidue` in `daemon.log` when a worktree is deregistered from git but its directory remains on disk, since nothing in Rove lists that path again.
20. In `core/index.ts`, `onSalvage` and deletion callbacks write to `daemon.log` because the task row is already gone by then, `tearDownSession` runs before a landed worktree is unlinked (while shared children keep their aliased PTYs), and boot-time saved-repo backfill (`backfillSavedReposFromProjects`) and home-directory pruning (`isHomeDir`) run idempotently once per boot.
21. `planRound` in `round.ts` assigns one shared `groupId` (required by `collect --group`) and `#i/N` titles in creation order matching `handlers-add.ts` when `attempts > 1`; for `attempts <= 1` it emits one unsuffixed sibling with no `groupId`, because a lone fork is not a round.
