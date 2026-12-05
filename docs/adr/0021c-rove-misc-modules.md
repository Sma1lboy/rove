# ADR 0021c — Rove client, engine, machine, monitor, orchestrator, and state rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove/src/` holds small domain modules outside `cli/`, `core/`, `tui/`, and `bundled-plugins/` (`client/`, `connectors/`, `engine/`, `keys/`, `lib/`, `machines/`, `monitor/`, `orchestrator/`, `state/`, `tabs/`). These rules were comments in that code until ADR 0004 moved them here. Auto-routing rubric measurements live in [`docs/design/auto-routing-classifier-interface.md`](../design/auto-routing-classifier-interface.md), and terminal/workspace session rules live in [ADR 0012c](./0012c-tui-terminal-and-workspace.md).

## Decision

### Pane orchestrator, connectors, and palette (`client/connect-pane-orchestrator.ts`, `connectors/registry.ts`, `keys/palette-actions.ts`)

1. `connectPaneOrchestrator` (`client/connect-pane-orchestrator.ts`) connects through non-spawning `connectIfRunning` and calls `remote?.dispose()` if `init()` throws. A helper pane must not resurrect an idle-stopped daemon, and an undisposed half-built orchestrator leaks its socket and keeps a consumer-less reconnect loop running forever.
2. `connectors/registry.ts` is the sole place Rove names chat connector packages, loads them lazily so plain CLI commands never pay their import cost, and catches per-connector load/start failures in `startChatConnectors` so one broken connector cannot take the daemon down.
3. `capturePaletteActions` (`keys/palette-actions.ts`) re-queries `availableActions` at invoke time and matches the originating `owner`, `id`, `key`, and `prefix` after closing the palette's modal barrier. Running a captured handler blindly would execute actions that became disabled or unmounted while the palette was open.

### Engine helpers (`engine/claude-code-local/trust.ts`, `engine/proc-descendants.ts`, `engine/session-discovery.ts`, `engine/tier-rubric-source.ts`)

4. `trustClaudeWorktree` (`engine/claude-code-local/trust.ts`) merges `hasTrustDialogAccepted` via `updateSharedJsonSync` (refusing symlinked config files) and prefers a populated legacy `.config.json` over `~/.claude.json` when present. Hosted sessions cannot answer Claude's folder-trust prompt, overwriting would drop `allowedTools` and MCP settings, and Claude still prefers a non-empty legacy store even when the newer file exists.
5. `procDescendantRows` (`engine/proc-descendants.ts`) walks `/proc/<pid>/task/<tid>/children` on Linux (falling back to `psSnapshot` when unavailable or off Linux) with a `visited` set and treats `ENOENT`/`ESRCH` (`gone`) as a vanished child rather than a failed probe. Reading only the anchor subtrees avoids forking `ps -A` every 2 s, checking every thread catches children forked by non-main threads, and `visited` bounds pid-reuse cycles; callers cannot use `descendantSnapshot` for ancestry checks outside the anchors.
6. `engineSessionExists` and `discoverSessionId` (`engine/session-discovery.ts`) check existence through `listSessionIdsForWorktree` rather than `readHistory(id).length > 0`, returning `[]` on reader errors. Engines with paths-only readers (such as Kimi) would otherwise read as missing and respawn blank on restart.
7. `buildTierRubric` (`engine/tier-rubric-source.ts`) extracts the rubric at build time (`packages/rove/scripts/build-tier-rubric.ts`, verified by `test/engine/tier-rubric-generated.test.ts`) from the three `docs/design/auto-routing/` files and throws on any unrecognized shape rather than degrading. The published CLI ships `src/` without `docs/`, and silent degradation would alter classifier behavior without failing the build.
8. `rubricSections` matches `"## <tier> "` with a trailing space so a prefix cannot match a longer heading, `buildTierRubric` keeps the upstream criteria key `边界` verbatim because the model reads JSON keys as prompt text, and `slice` names its remainder `tail` instead of `rest` so `test/architecture/argv-flag-guards.test.ts` does not mistake `rest.indexOf(` for a CLI flag probe.

### Shared lib helpers (`lib/clipboard-command.ts`, `lib/failure-hint.ts`, `lib/open-external.ts`, `lib/path-glob.ts`, `lib/row-status-glyph.ts`)

9. `CLIPBOARD_CANDIDATES` (`lib/clipboard-command.ts`) stores argv arrays (never shell strings, since Windows has no `sh`), includes `clip` and PowerShell `Set-Clipboard` on `win32` because Windows terminals may refuse OSC 52, and probes `pbcopy` like every other tool so a missing binary returns `null` instead of failing silently.
10. `systemOpenArgv` (`lib/open-external.ts`) passes an empty title slot (`["cmd", "/c", "start", "", absPath]`) on Windows so `start` does not consume a space-containing path as its window title, and `openWithSystemViewer` soft-fails so a missing opener never crashes the TUI.
11. `globToRegExp` (`lib/path-glob.ts`) replaces `Bun.Glob` because `import "bun"` does not resolve under Vitest, folds a trailing `/` after segment-level `**` so `a/**/b` matches `a/b`, and `matchPathGlob` tries both full path and basename while returning `false` on unparseable patterns.
12. `row-status-glyph.ts` is the sole status-to-glyph/tone mapping shared by the TUI and web (no `@/` imports or i18n so web bundles it directly): amber marks waits a user can clear (rate limit, question) and red marks broken states requiring action (error, dead engine, restored session, failed deletion). `failureHint` (`lib/failure-hint.ts`) preserves RPC remediation text when present and defaults unknown failures to read-only diagnosis.

### Machines (`machines/auto-update.ts`, `machines/daemon-hub.ts`, `machines/host-key.ts`, `machines/reverse-tunnel.ts`, `machines/setup.ts`)

13. `startMachineAutoUpdate` (`machines/auto-update.ts`) upgrades older connected machines only when the channel's published `head` is newer (`isNewerSemver`), tries each `(alias, version)` once, treats an unreachable machine as busy so it is retried later rather than interrupted, treats an older daemon omitting `invoking` as idle, and logs to `daemon.log` (`logDaemonInfo`) so unattended installs remain auditable.
14. `daemon-hub.ts` publishes an empty `machines` snapshot when no remote machines remain configured so late subscribers do not replay removed machines from the bus's last-value cache.
15. `host-key.ts` resolves target host, port, and `HostKeyAlias` via `ssh -G` (`parseSshG`) and skips scanning proxied destinations (`ProxyJump`/`ProxyCommand`) or unreachable hosts. `ssh-keyscan` ignores proxies and would fingerprint the wrong host, while skipping lets SSH's own connect report the real error.
16. `reverse-tunnel.ts` resolves `ssh` to an absolute path (`absoluteSsh`) for systemd/launchd service files because OS supervisors run with a minimal `PATH`, and builds `reverseTunnelArgv` to fail fast and detect dead links in ~45 s so the supervisor restarts it.
17. `setup.ts` separates reversible local `run` fixes, setup-only `install` fixes, and printed `manual` steps (never editing `~/.ssh/config` or shell rc files), uses `grep -qxF` in `authorizeKeyScript` for idempotent appends, skips the shell `authorized_keys` one-liner on Windows targets, and stops `establishMachine` if the same failure survives its own fix so setup cannot loop forever.

### Monitor, orchestrator, state, and tabs (`monitor/*`, `orchestrator/*`, `state/*`, `tabs/terminal-tab-identity.ts`)

18. `latestTranscriptMtime` (`monitor/activity.ts`) and `deriveTitleFromSession` (`monitor/auto-title.ts`) read through `EngineHistoryReader` (custom engines get the empty reader so they never misread another engine's store); `titleFromMessages` round-trips through `Buffer.from(..., "utf8").toString("utf8")` to break JSC string-slice retention of huge opening prompts, and `deriveTitleFromSession` scans oldest-first up to `MAX_SESSIONS_SCANNED` because an opening record may be non-text.
19. `maybeAutoStart` (`monitor/status-rules.ts`) performs only `backlog` → `in_progress` on `turn-start` when `experimental.autoStatus` is enabled, leaving user-placed cards alone so dragging a card back to Backlog sticks until the next turn starts.
20. `sweepIndexLeftovers` (`orchestrator/index/sweep.ts`) runs at daemon boot (never inside the save critical section), removes staging files older than `TMP_MAX_AGE_MS` (5 min) left by `kill -9`, and clears `tasks.json.lock` only via `clearStaleLock` when the recorded pid is dead and the file contents still match, then checks `!existsSync(lockPath)` because `releaseSync` no-ops if another process took the lock.
21. `syncWorktreeWithBase` (`orchestrator/sync-base.ts`) merges rather than rebases (bounded by `SYNC_TIMEOUT_MS`, 60000 ms) and leaves a conflicted merge in place with `SYNC_CONFLICT` so the user can resolve or run `git merge --abort` without stranding a live engine on a detached HEAD. It checks `git status --porcelain=v1` (including untracked files) up front and throws `SYNC_WORKTREE_DIRTY` naming the files so users commit instead of stashing across shared linked worktrees.
22. `sweepAttachments` (`state/attachment-sweep.ts`) deletes only Rove-owned `OWN_FILE` (`attach-*`/`paste-*`/`transcript-*`) entries older than `keepDays` (`normalizeKeepDays`, 0 = keep forever) that are not named in `REFERENCE_FILES` (`tasks.json`, `issues.json`, `automations.json`, `pending-starts.json`), leaving foreign files in the directory untouched.
23. `migrateRenamedStateKeys` (`state/state-key-migration.ts`) runs at startup before any reader, peeks with a raw string check (`RENAMED_KEY_PREFIXES`) and `isStateObject` before calling `updateStateFile`, deletes legacy keys superseded by an existing new key, and never throws. Calling `loadStateFile` or `updateStateFile` on an unparseable file would quarantine it as `.corrupt-*`, and re-reading under the lock ensures only current on-disk keys are moved.
24. `demoteExitedEngine` (`tabs/terminal-tab-identity.ts`) resets an engine tab to a shell only on a real vendor-to-confirmed-`null` probe edge (never on `null` alone during spawn, and never for `ptyTask` viewport tabs), drops only the session pin and `lastTitle` while keeping manual `title`, ordinal, split layout, and `autoTitle`, and never promotes a shell tab into an engine tab because a manually started CLI has no Rove-pinned resume session.

## Consequences

`startMachineAutoUpdate` (`machines/auto-update.ts`) skips Windows machines because `rove update` over SSH to Windows is unproven (`machine update` remains manual). `readReferences` (`state/attachment-sweep.ts`) scans four state files by substring once a day and will need a path index if those files grow past a few megabytes.
