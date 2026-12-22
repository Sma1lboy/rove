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

### Hook spool (`rove-cli-shim.ts`, `hook-spool.ts`, `hook-report.ts`)

- 5a. The installed hook command stays `rove hook <verb> …`. The fast path lives in the `rove` script that Rove puts first on a session's `PATH` (`roveCliShimScript`), so no engine config is rewritten, Codex does not ask to trust the hooks again, and cleanup and repair need no second command shape. A session Rove did not start resolves another `rove` and pays the old cost.
- 5b. The script writes one record to `~/.rove/hook-spool` (0700) using only zsh builtins: a `.tmp` file, then a rename. `/bin/sh` needed `cat` and `mv` and took more than twice as long on macOS, so a machine without zsh keeps the plain `sh` script. Windows has no script. Claude Code's `async: true` was not used: it removes the wait but still starts the process, does not promise order, and `claude -p` kills hooks still running at exit.
- 5c. `hook-spool/daemon` holds the pid and socket of the daemon that reads the directory. The script uses the spool only when that pid is alive and equals `daemon.pid`, so an older daemon that never reads the directory is not handed events. In every other case it runs the CLI. `rove hook` itself writes the record when no daemon answers and the event names a session, so events during a restart wait for the next daemon.
- 5d. The file name is the time the hook started; that time travels as `at`. `HookSpool` handles records one at a time in that order, unlinks each before handling it (a crash loses one event rather than repeating it), and gives up on a stuck one after 5 s. `fs.watch` only shortens the wait; a 1 s poll does the work when it does not fire.
- 5e. A report that arrives by RPC first awaits `drain()`, so the two routes keep one order. `drain()` called during boot returns after the backlog. Code that judges a turn from hook events must await it first. `DaemonActivityRegistry.report` and `AttentionInboxStore.record` ignore an event older than what they hold.
- 5f. The script stops reading 50 ms after input ends in `}`, or after 500 ms of silence, because some engines leave stdin open (rule 1). `HOOK_ENV_NAMES` lists the variables a record carries; a new `isUnattendedSession` check must add its variable there.

### Process self-relaunch (`self-relaunch.ts`)

6. `planSelfRefresh` checks conditions in strict precedence: a gone install (`staleInstall`) wins first because relaunching would exec a deleted file; `daemonRestarting` wins next and reloads only the client so it does not race a respawn onto the same socket; any remaining version mismatch restarts both sides without guessing which is older so both converge on the installed build.
7. `selfRelaunchArgv` builds the command from `execPath`, `execArgv`, entry script, and user args rather than calling `roveCliInvocation()`. Bun keeps flags such as `--conditions=browser` in `execArgv` (dropping them resolves the wrong OpenTUI entry), and `PATH` may point at another install while npm overwrote the running entry file in place.
8. `relaunchSelf` awaits terminal restoration before calling `process.execve`, or the successor inherits armed mouse tracking and kitty keyboard mode. It tries `process.execve` inside `try/catch` instead of checking the OS, falling back to an inherited-stdio spawn where `execve` is unavailable (such as Windows).

### CLI subcommand lists (`subcommands.ts`)

9. `TOP_LEVEL_SUBCOMMANDS` is kept separate from the CLI dispatch table and checked against `topLevelUsage` (`packages/rove/src/cli/usage.ts`) by `packages/rove/test/cli/usage.test.ts` so shell completions and help text cannot drift apart.
10. `SUBCOMMAND_VERBS` (`VerbedSubcommand`) stays import-free so each subcommand module (`daemon-cmd.ts`, `gateway-cmd.ts`, `machine-cmd.ts`, `mod-cmd.ts`, `repo-cmd.ts`, `skill-cmd.ts`, `theme.ts`, `packages/rove-lark/src/cli.ts`, `packages/rove-weixin/src/cli.ts`) validates argv against it directly. `api` is excluded because its verbs load lazily from `VERBS`.
