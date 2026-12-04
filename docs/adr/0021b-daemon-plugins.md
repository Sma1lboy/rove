# ADR 0021b — Daemon plugin runtime, manifest, settings, and mods

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-daemon/src/plugins/` owns plugin manifest parsing, setting validation and `.env` storage, file permission repair, the installed-plugin registry, snapshot-to-event reduction, hook execution, pane launch argv composition, built-in mod gating, and the out-of-process mod host. These rules were comments in that code until ADR 0004 moved them here. High-level plugin and mod architecture lives in [`docs/design/plugins.md`](../design/plugins.md), [`docs/design/plugin-events.md`](../design/plugin-events.md), and [`docs/design/mods.md`](../design/mods.md).

## Decision

### Manifest, settings, and permissions (`manifest.ts`, `manifest-coerce.ts`, `setting-keys.ts`, `settings-env.ts`, `permissions.ts`)

1. `RESERVED_ENGINE_IDS` (`manifest.ts`) duplicates the built-in and shipped contrib engine ids inside `packages/rove-daemon`, and `parseCanonicalPluginManifest` treats claiming one as fatal. `packages/rove-daemon` cannot import `packages/rove`, a rove-side test locks the lists together, and shadowing a built-in id would silently reroute engine launches through plugin data.
2. `parseCanonicalPluginManifest` rejects invalid `first_message_delivery` values as fatal (never falling back to `"argv"`) while unknown pane placements warn and fall back to `"split"`. Passing a prompt as a positional argv breaks CLIs whose positional is a subcommand or directory, so a typo must not silently fall back to `"argv"`.
3. `LOCAL_ID_RE` (`manifest.ts`) forbids dots in local action, pane, and page ids (unlike `PLUGIN_ID_RE`) so qualified `<plugin.id>.<local.id>` names split unambiguously.
4. `asSettingDefault` (`manifest-coerce.ts`) encodes boolean `true` as `"1"` and `false` as `undefined` (absent), matching `writePluginSettings` (`settings-env.ts`), where an empty string removes the key. `asTimeoutMs` enforces `TIMEOUT_MIN_MS` (100 ms) so tiny typos cannot kill hooks before exec and caps the upper bound so hooks cannot pin processes for hours.
5. `settingKeyRejection` (`setting-keys.ts`) enforces `SETTING_KEY_RE` and blocks `RESERVED_SETTING_KEYS` (process execution controls such as `PATH`, `LD_PRELOAD`, `NODE_OPTIONS`, `GIT_SSH_COMMAND`) while allowing API-key names. Settings land in a `.env` file sourced by plugin scripts, so shell syntax or loader variables in an editable preference row would hijack execution.
6. `oneLine` (`settings-env.ts`) strips embedded newlines from setting values instead of rejecting them. Callers save from dialogs with no error channel, and an embedded newline in `.env` would inject a second variable assignment.
7. `tightenPluginPermissions` and `tightenInstalledPluginPermissions` (`permissions.ts`) repair owner-only `0600`/`0700` modes on plugin config, state, logs, and `plugins.json` at daemon boot and after `writePluginSettings`, swallowing chmod errors. `mode` on file creation only applies to new paths and leaves pre-existing `0644`/`0755` installs exposed, and a `0600` file inside a `0755` directory still leaks its name and mtime.

### Registry, events, and runtime host (`registry.ts`, `events.ts`, `task-diff.ts`, `runtime.ts`)

8. `registry.ts` treats a corrupt `plugins.json` as empty rather than crashing the daemon, writes updates atomically via `<path>.tmp-<pid>` at mode `0600`, and re-anchors managed checkout roots with `withCanonicalRoot` while leaving linked local-dev roots untouched. A torn write would otherwise read as nothing installed and lose every plugin.
9. `startPluginHost` (`runtime.ts`) replays `bus.snapshot()` into the host before live events arrive, and `PluginEventReducer` (`events.ts`) treats the first `task.snapshot` as baseline without emitting events (while `bornWithWorktree` still emits `worktree.created` on later adopt creates). Without seeding the baseline, either daemon start would re-fire `task.created` for every existing task or the first real mutation would be eaten as baseline.
10. `diffTask` (`task-diff.ts`) excludes `updatedAt`, `createdAt`, `quotaResume`, and `deletion` from `WATCHED_FIELDS`, and `samePr` ignores per-poll PR bookkeeping fields. Watching bookkeeping fields would fire `task.changed` or `task.pr-changed` on every poll tick.
11. `PluginEventReducer.trackRateLimit` (`events.ts`) records `limitedSince` per task+tab (ignoring tab-less rollups for tasks in `tabbed`) and emits `agent.rate-limit-recovered` only on a completed turn rather than `turn-start`, because a re-prompt can immediately hit the same rate limit again.
12. `PluginHost` (`runtime.ts`) stat-polls `plugins.json`, manifests, and mod source files every `REGISTRY_POLL_MS` (200 ms) rather than using `fs.watch` (macOS FSEvents drops writes during async startup), stamps manifests before the first load and even when unparseable so fixing a typo triggers reload, and diffs `plugin.enabled`/`plugin.disabled` against `enabledIds` (registry membership) rather than parsed plugins so a TOML typo never fires teardown.
13. `PluginHost` wraps `handleChannel`, `handleUiReport`, `handleEngineReport`, per-plugin dispatch (`dispatchTo`), the reload timer, and `run` in try/catch guards so no bad payload, NUL byte in TOML argv, or failing plugin can throw out of the daemon's snapshot bus, RPC handler, or timer loop. `handleEngineReport` bypasses the client bus because `tool.*` events would flood every client when only plugins consume them.
14. `PluginHost.stop` reaps `inFlight` hooks before running `[[shutdown]]` hooks and awaits them with `Promise.allSettled` (bounded by `SHUTDOWN_GRACE_MS`, 3000 ms). Reaping first stops a wedged 30 s event hook from holding stdout/stderr pipes across daemon stop, and `allSettled` ensures one failing shutdown hook never leaves other plugins' hooks orphaned on `process.exit`.

### Hook runner, mod host, panes, and built-in mods (`hook-run.ts`, `mod-host.ts`, `pane-command.ts`, `builtin-mods.ts`, `outdated-cache.ts`)

15. `hook-run.ts` spawns POSIX hooks in their own process group via `detachOptions` and kills the negative pid at `HOOK_TIMEOUT_MS` (30000 ms) or `timeout_ms`, writes a `phase: "running"` log entry at `HOOK_SLOW_MS` (2000 ms, capped at half the budget so it precedes kill), and rotates `log.jsonl` at `PLUGIN_LOG_CAP_BYTES` (4 MiB) with mode `0600`. Killing only the shell leaves child processes such as `curl` holding daemon pipes open, and `0600` protects tokens captured in hook output.
16. `hook-run.ts` creates plugin config and state dirs at mode `0700` inside a try/catch and records a failure instead of spawning if creation fails, because running without those dirs breaks the `ROVE_PLUGIN_*_DIR` contract.
17. `ModHost` (`mod-host.ts`) caps open panes per mod at `MOD_MAX_PANES` (8), drops stdout lines over `MAX_LINE_BYTES` (512 KiB), resets restart backoff after `HEALTHY_RUN_MS` (60000 ms), clears `running.events` on respawn, ignores `stdin` errors to prevent `EPIPE` crashes in the daemon, keeps the last valid tree when a new tree is refused, and verifies `treeHasControl` before forwarding `press`/`submit` so stale clients cannot trigger removed controls.
18. `buildPaneArgv` (`pane-command.ts`) wraps plugin panes in `[resolveSessionShell(), "-ilc", script]` using `shq` quoting and injects `ROVE_PLUGIN_TASK_ID` from `taskId`. Running through the interactive login shell matches engine-tab `PATH`/exports, and matching by `cwd` alone is ambiguous when directory tasks share a path.
19. `builtin-mods.ts` stores only installed ids in `builtin-mods.json` (so uninstalling preserves the feature's data on disk), reads `TEST_OVERRIDE_ENV` (`ROVE_TEST_BUILTIN_MODS`) for test suites, and throws `MOD_NOT_INSTALLED`-prefixed errors via `requireBuiltinMod` so `rove api` lifts the code automatically.
20. `readOutdatedCache` (`outdated-cache.ts`) returns `[]` when missing, corrupt, or older than `OUTDATED_CACHE_TTL_MS` (24 hours) so Settings never touches the network.

## Consequences

`modSourceStamp` (`runtime.ts`) stamps the files named in `mod.command` and the files beside each that share its extension: a mod whose sources sit in subfolders, or in another language than its entry, still restarts only when the entry or a sibling is saved. Files of other extensions are left out so a mod that writes its own data beside its entry does not restart itself.
