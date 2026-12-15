# ADR 0009c — Engine hook callbacks, self-relaunch, and CLI subcommands

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-api/src/cli/hook-cmd.ts`, `self-relaunch.ts`, and `subcommands.ts` live alongside `rove api` in `packages/rove-api`. These rules were comments in that code until ADR 0004 moved them here. The hook non-spawning / exit-0 contract, the `tool.*` volume gate, and retired worktree hooks are already documented in [`docs/design/engine-internals.md`](../design/engine-internals.md).

## Decision

### Engine hook callbacks (`hook-cmd.ts`)

1. `readTextWithTimeout` clears its 500 ms timer (`STDIN_READ_TIMEOUT_MS`) as soon as the read settles, and `readStdinText` calls `process.stdin.destroy()` on Node once `isCompleteJson` succeeds. Without both, a hook writer that leaves stdin open holds the event loop for 500 ms on every tool call and turn boundary machine-wide.
2. `runHookSubcommand` merges `--payload <json>` into the stdin payload and silently drops malformed JSON. Engines whose exec helper cannot pipe stdin (such as pi's `pi.exec`) pass their payload through that flag.
3. Without `--task-id`, `runHookSubcommand` drops events when any adapter's `isUnattendedSession(process.env)` is true. A nested headless engine inherits the tab's `ROVE_TASK_ID`/`ROVE_TAB_ID` and would otherwise report its own turns as the parent tab's completion. Codex counts as nested when `CODEX_THREAD_ID` is set or `CLAUDECODE` is `1`: Codex and Claude put those on every tool-call child and Codex passes its environment to hooks unchanged, so a `codex exec` started by an engine's tool call carries them and a tab's own Codex does not. Both launch lines (`buildEngineSessionLaunch`, `shellIdentityInput`) blank the two variables through `NESTED_ENGINE_ENV_RESET`, because a PTY host started from inside an engine session would otherwise hand them to every tab.
4. `cwd` resolves in authority order: payload `cwd`, then the adapter's own field (Cursor runs hooks in `~/.cursor` and puts the workspace in `workspace_roots`), then `process.cwd()`. Explicit `--task-id` beats `ROVE_TASK_ID`, which beats the daemon's cwd map because tabs in one worktree share a cwd.
5. `ensureGlobalRoveHooks` skips settings-managed activity hooks for an engine whose hooks another mechanism already carries (both would double-fire), except when `modsWantToolEvents` is true because `tool.*` hooks are settings-managed only. Legacy installs are only reported, never silently removed; removal belongs to `rove hook cleanup` (`runHookCleanup`).

### Process self-relaunch (`self-relaunch.ts`)

6. `planSelfRefresh` checks conditions in strict precedence: a gone install (`staleInstall`) wins first because relaunching would exec a deleted file; `daemonRestarting` wins next and reloads only the client so it does not race a respawn onto the same socket; any remaining version mismatch restarts both sides without guessing which is older so both converge on the installed build.
7. `selfRelaunchArgv` builds the command from `execPath`, `execArgv`, entry script, and user args rather than calling `roveCliInvocation()`. Bun keeps flags such as `--conditions=browser` in `execArgv` (dropping them resolves the wrong OpenTUI entry), and `PATH` may point at another install while npm overwrote the running entry file in place.
8. `relaunchSelf` awaits terminal restoration before calling `process.execve`, or the successor inherits armed mouse tracking and kitty keyboard mode. It tries `process.execve` inside `try/catch` instead of checking the OS, falling back to an inherited-stdio spawn where `execve` is unavailable (such as Windows).

### CLI subcommand lists (`subcommands.ts`)

9. `TOP_LEVEL_SUBCOMMANDS` is kept separate from the CLI dispatch table and checked against `topLevelUsage` (`packages/rove/src/cli/usage.ts`) by `packages/rove/test/cli/usage.test.ts` so shell completions and help text cannot drift apart.
10. `SUBCOMMAND_VERBS` (`VerbedSubcommand`) stays import-free so each subcommand module (`daemon-cmd.ts`, `gateway-cmd.ts`, `machine-cmd.ts`, `mod-cmd.ts`, `repo-cmd.ts`, `skill-cmd.ts`, `theme.ts`, `packages/rove-lark/src/cli.ts`, `packages/rove-weixin/src/cli.ts`) validates argv against it directly. `api` is excluded because its verbs load lazily from `VERBS`.
