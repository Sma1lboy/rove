# ADR 0019c — Contrib engine hook and trust adapters

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/engine/` holds lightweight hook, plugin, and trust adapters for `antigravity-local/`, `cursor-local/`, `devin-local/`, `droid-local/`, `grok-local/`, `hermes-local/`, `mastracode-local/`, `opencode-local/`, and `qodercli-local/`. These rules were comments in that code until ADR 0004 moved them here. Per-engine hook overview lives in [`docs/ENGINES.md`](../ENGINES.md), and Cursor's `cwdFromPayload` precedence is in [ADR 0009c](./0009c-hooks-and-self-relaunch.md).

## Decision

### Trust and session-start adapters (`antigravity-local/trust.ts`, `cursor-local/hook-adapter.ts`, `devin-local/hook-adapter.ts`, `droid-local/hook-adapter.ts`, `grok-local/hook-adapter.ts`, `qodercli-local/hook-adapter.ts`)

1. `trustAntigravityWorktree` (`antigravity-local/trust.ts`) leaves an unreadable or corrupt `~/.gemini/antigravity-cli/settings.json` untouched instead of resetting it, because that file also stores the user's Antigravity settings.
2. `CursorHookAdapter` (`cursor-local/hook-adapter.ts`) reads `session_id` with fallback to `conversation_id` in `sessionFromPayload` to cover older Cursor event payloads, writes bare `{ command }` flat entries (`CURSOR_FORMAT`, no `type` field), and skips install when the config directory is absent so machines without Cursor stay untouched.
3. `DevinHookAdapter` (`devin-local/hook-adapter.ts`) and `DroidHookAdapter` (`droid-local/hook-adapter.ts`) extend `SessionStartHookAdapter` with one `SessionStart` entry and omit `matcher`. `QodercliHookAdapter` (`qodercli-local/hook-adapter.ts`) keeps that base for its install guard but installs Claude Code's whole event map (`QODERCLI_HOOK_EVENT_MAP`), because Qoder CLI's hook events and stdin fields are Claude Code's; entries without a matcher get `"*"` because Qoder CLI's schema takes one, and payload details are read by `ClaudeHookAdapter`. Its settings path follows `QODER_CONFIG_DIR`, the only override the CLI reads (checked against `@qoder-ai/qodercli` 1.1.106; the earlier `QODERCLI_CONFIG_DIR` was never read by it). The first prompt rides `-i` because a positional prompt runs Qoder CLI non-interactively and exits.
4. `GrokHookAdapter` (`grok-local/hook-adapter.ts`) overrides `installGuardDir` to check `$GROK_HOME` (default `~/.grok`) instead of `hooks/`, because a fresh Grok install has no `hooks/` directory yet and guarding on `hooks/` would skip the first install. `sessionFromPayload` reads both camelCase `sessionId` and snake-case `session_id` from stdin without widening the payload seam for `GROK_SESSION_ID`.

### Hermes, MastraCode, and OpenCode-family adapters (`hermes-local/*`, `mastracode-local/hook-adapter.ts`, `opencode-local/*`)

5. `setHermesPluginEnabled` (`hermes-local/config-yaml.ts`) is a pure line-based YAML editor that handles only a block `plugins:` → `enabled:` list (appending the block when absent, or expanding `enabled: []` on install) and refuses flow sequences or tab-indented lines (`indentOf`), avoiding a YAML library round-trip that would reformat user comments and key order. `keyAt` accepts quoted keys (such as `"plugins":`) so a quoted mapping is not duplicated, and list scanning stops only at a non-item key at indent ≤ 2 because YAML allows `- item` lines flush with `enabled:`.
6. `HermesHookAdapter` (`hermes-local/hook-adapter.ts`) returns `hermesConfigPath()` (`config.yaml`) from `globalSettingsPath()` rather than the plugin directory so `rove doctor` names the file that gates loading, writes the dormant plugin files (`plugin.yaml`, `__init__.py`) even when the YAML edit refuses so manual enabling works, and passes the raw YAML string through `updateSharedJson` as a one-field object to reuse its lock, compare-and-swap, and tmp-plus-rename writes.
7. `renderHermesPluginSource` (`hermes-local/plugin-source.ts`) limits reports to interactive platforms because Hermes also fires `on_session_start`, `on_session_reset`, and `pre_llm_call` for batch and API sessions that have no terminal pane.
8. `MastracodeHookAdapter` (`mastracode-local/hook-adapter.ts`) maps `PermissionResult` to `turn-start` so approved or denied prompts immediately restore the running state, writes flat `{ type: "command", command }` entries (`MASTRACODE_FORMAT`), and skips `PreToolUse` and `SubagentStart`/`SubagentEnd` because they only re-assert working at the cost of a subprocess per call.
9. `OpencodeFamilyHookAdapter` (`opencode-local/hook-adapter.ts`) serves both `opencode` and `kilo` with one class parameterized by `FAMILY_DIRS` (`~/.config/opencode/plugins/` vs `~/.config/kilo/plugin/` — writing into the wrong subdirectory leaves the plugin unloaded), guards install on the grandparent config directory, and classifies `session.error` text in `opencodeFailureDetail` so rate limits arm auto-resume while billing errors do not.
10. `renderOpencodePluginSource` (`opencode-local/plugin-source.ts`) emits exactly one named export in `rove-agent-state.js`, because OpenCode's legacy plugin loader registers every export of the module as a plugin and any second export either throws or doubles every event report.
