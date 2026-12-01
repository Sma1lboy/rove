# ADR 0019b — ACP, Bob, Copilot, Kimi, and Pi-family adapters

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/engine/` holds local adapters for `acp-local/`, `bob-local/`, `copilot-local/`, `kimi-local/`, and `pi-local/`. These rules were comments in that code until ADR 0004 moved them here. High-level engine tables, transcript locations, and hook summaries live in [`docs/ENGINES.md`](../ENGINES.md), [`docs/design/engine-internals.md`](../design/engine-internals.md), and [`docs/design/plugin-events.md`](../design/plugin-events.md).

## Decision

### ACP adapter and bridge (`acp-local/adapter.ts`, `bridge-runner.ts`, `client.ts`, `history.ts`)

1. `insertAcpBridgeFlags` (`adapter.ts`) inserts every `_acp-bridge` flag (`--bypass-permissions`, `--resume`, `--prompt`, `--model`) immediately before `--` (wrapping first via `ensureAcpBridgeWrapped`), keeping bridge flags separated from the downstream agent's argv. `ACP_ENGINE_ENTRY` sets `interruptSequence` to `"\x03"` because `runAcpBridgeSubcommand` maps `SIGINT` mid-turn to ACP `session/cancel` without killing the session.
2. `runAcpBridgeSubcommand` (`bridge-runner.ts`) emits DECSET 2004 (`\x1b[?2004h`) on startup and strips raw `\x1b[200~`/`\x1b[201~` paste wrappers on input lines, so Rove's `awaitPasteReady` delivers follow-up prompts immediately without leaking escape bytes into prompts. On `--resume` of an existing transcript, `suppressReplay` silences history updates during `session/load` so resumed turns are not written twice to JSONL.
3. `AcpClient.handleLine` (`client.ts`) ignores non-JSON lines on stdout rather than failing the stream, because ACP agents may emit diagnostic text alongside JSON-RPC frames.
4. `canonicalWorktreeSync` (`history.ts`) resolves symlinks before `encodeAcpWorktree` hashes the directory so writer and reader agree on paths such as macOS `/var` vs `/private/var`, and `safeSessionId` rejects path-traversal characters before touching the filesystem. `AcpTurnDetector` implements `EngineTurnDetector` without runtime inheritance to avoid a module cycle through `registry.ts` → `acp-local/adapter.ts` → `turn-detector.ts`, and scans only the newest 4 sessions to match Claude's bound.

### IBM Bob Shell (`bob-local/db.ts`, `history.ts`, `screen.ts`, `trust.ts`)

5. `bobQuery` (`db.ts`) opens `~/.bob/db/bob.db` read-only, runs one query, and closes it immediately (using `bun:sqlite` under Bun and `node:sqlite` under Node tests); a long-lived handle holds a WAL reader open across Bob's writes, and any open or query failure returns `[]` so a missing database reads as no history.
6. `listSessionIdsForWorktree` and `bobHistoryReaderFor` (`history.ts`) key sessions on `json_extract(env, '$.workspace')` rather than `tasks.directory`, because `tasks.directory` was empty on all 42 rows measured on Bob 2.0.5. `blocksFor` pairs `tool` messages with assistant `toolCalls` positionally via `pendingCalls` because a Bob `tool` message carries its own id instead of the call id (0/104 matched on 2.0.5), and `neutralRole` drops `system` rows (~80 KB role prompt) while mapping `tool` to `user`.
7. `BOB_SCREEN_MANIFEST` (`screen.ts`) places the expired-token sign-in rule (`"complete sign-in in your browser"` → `blocked`) and working rules ahead of the mode footer (`idle`), because Bob draws its mode footer while streaming and an expired sign-in screen would otherwise leave the prior badge stuck.
8. `trustBobWorktree` (`trust.ts`) pre-writes `~/.bob/trustedFolders.json` alongside the catalog's `--trust` launch flag so users who replace the launch command still skip the folder gate, and starts from `{}` on corrupt JSON rather than blocking launch.

### GitHub Copilot CLI (`copilot-local/history.ts`, `hook-adapter.ts`, `screen.ts`, `trust.ts`)

9. `parseWorkspaceYaml` (`history.ts`) strips trailing `\r` from every line because Copilot writes CRLF on Windows and a trailing `\r` breaks `cwd` matching and quote stripping. `foldEvents` snapshots all of `CopilotParseState` at append-cache boundaries (the stream is not line-local because `session.start` sets `sessionId`) and copies `firstUserMessage` through `Buffer.from(...).toString("utf8")` so a JSC string slice does not pin the full message buffer.
10. `CopilotHookAdapter` (`hook-adapter.ts`) installs only PascalCase `SessionStart` (camelCase `sessionStart` does not fire, github/copilot-cli#1730) using flat `{ type: "command", command }` entries (`COPILOT_FORMAT`) for cross-platform installs, leaves turn state to `COPILOT_SCREEN_MANIFEST`, skips install when `~/.copilot` is absent, and validates config with the flat parser in `hookConfigRefusal` instead of the nested Claude/Codex parser.
11. `COPILOT_SCREEN_MANIFEST` (`screen.ts`) declares the `blocked` dialog rule ahead of the `working` cancel-hint rule, because a permission or picker dialog shows a confirm hint beside the cancel hint and would otherwise classify as working.
12. `trustCopilotWorktree` (`trust.ts`) uses `splitJsoncHeader` to strip only leading `//` lines before `JSON.parse` and replay them verbatim on write (stripping `//` inside the JSON body would corrupt paths inside strings), keeps `carriedHeader` per call so `updateSharedJsonSync` retries match the bytes reloaded, and falls back to `{}` on corrupt JSON.

### Kimi Code (`kimi-local/history.ts`, `hook-adapter.ts`, `screen.ts`, `trust.ts`, `binary.ts`)

13. `worktreeSessionFiles` (`history.ts`) sorts Kimi sessions oldest-first by `<sessionDir>/agents/main/wire.jsonl` mtime rather than `session_index.jsonl` order so `.at(-1)` is the most recently active session for handoff, ignoring sub-agent directories (`agents/agent-N/`), and `transcriptPath` returns `null` if the stream file is missing on disk so handoff never hands another agent a dead path.
14. `KimiHookAdapter` (`hook-adapter.ts`) appends a `# >>> rove hooks` / `# <<< rove hooks` `[[hooks]]` block at EOF in `~/.kimi-code/config.toml` (swallowing the separator blank line on removal and using `JSON.stringify` for TOML basic-string quoting) with `HOOK_TIMEOUT_SECONDS` (10 s vs Kimi's 30 s default), leaving user TOML outside the markers untouched; install skips silently when `~/.kimi-code` is absent.
15. `KIMI_HOOK_EVENT_MAP` (`hook-adapter.ts`) wires `PermissionRequest` (a plain command hook in Kimi, unlike Codex's synchronous decision hook) and `Interrupt` (Kimi omits `Stop` after user interrupt) while omitting `Notification` (undocumented types would flag every idle prompt as awaiting input). `kimiFailureDetail` checks both `error_type` and `error_message` because Kimi codes `APIProviderQuotaExhaustedError` as `provider.api_error` (`rate_limit`) and its 403 5-hour limit as `provider.auth_error` (`billing`, which must not arm auto-resume); `rate_limit` drives the badge only because Kimi exposes no reset timestamp.
16. `KIMI_SCREEN_MANIFEST` (`screen.ts`) keeps separate 0.40.1 (`↑↓ navigate` + `esc exit`) and 0.37.2 (`↑↓ select` + `esc cancel`) question-panel rules so neither vocabulary half-matches the other.
17. `kimiTrustFilePath` and `trustKimiWorktree` (`trust.ts`) resolve symlinks with `realPathOrSelf` and lowercase the basename before hashing (`wd_<basename>_<sha256(realpath)[:12]>`) and writing `root`, matching Kimi 0.40.1's records; keying on an unresolved path or mixed-case basename fails to suppress the trust dialog.

### Pi and OMP (`pi-local/capabilities.ts`, `extension-source.ts`, `history-parse.ts`, `history.ts`, `hook-adapter.ts`, `screen.ts`)

18. `piCapabilities` and `ompCapabilities` (`capabilities.ts`) set `interruptSequence` to `"\u001b"` because both CLIs bind `Ctrl+C` to clear or exit rather than interrupt, and `ompCapabilities` forces `PI_FORCE_IMAGE_PROTOCOL`, `PI_KITTY_PLACEHOLDERS`, and `PI_FORCE_HYPERLINKS` in `inlineImageEnv` because terminal detection sees a scrubbed `TERM` inside a pane.
19. `renderPiExtensionSource` (`extension-source.ts`) subscribes only to the event intersection shared by `pi` and `omp` (omitting pi-only `agent_settled` and omp-only `session_stop`) so neither CLI logs unknown-event warnings. `PiFamilyHookAdapter.installActivityHooks` (`hook-adapter.ts`) checks `path.dirname(path.dirname(settingsFilePath))` rather than `vendorAgentDir` so custom paths and tests guard the actual target tree, and `piFailureDetail` classifies provider error text heuristically so 429 (`rate_limit`) arms auto-resume while 402/credits (`billing`) does not.
20. `parsePiSessionJsonl` (`history-parse.ts`) parses JSONL records in file order instead of walking the `id`/`parentId` tree, drops extension roles (`custom`, `hookMessage`, `bashExecution`), maps `toolResult` messages (whose call id and error flag sit outside `content`) into assistant-side `tool_result` blocks, and returns `undefined` from `usageFromMessage` when no counters exist so missing usage never reads as zero. Context size prefers OMP's `contextSnapshot.promptTokens` (plus `nonMessageTokens`) and falls back to the last turn's prompt total for pi.
21. `sessionDirNamesForWorktree` (`history.ts`) unions OMP's relative names (`encodeRelative` under `$HOME` and temp root, inserting `-` only when the prefix does not already end in `-`) with the absolute `--<path>--` form used by pi and older OMP builds, because every candidate names the same worktree and never mixes sessions. `findSessionFile` scans directory filenames without reading files because `readHistory` carries no worktree path.
22. `OMP_SCREEN_MANIFEST` and `PI_SCREEN_MANIFEST` (`screen.ts`) anchor spinner and footer regexes to line start and place `idle` rules last, so braille glyphs inside transcript output cannot false-trigger working and a resting footer cannot override working.

## Consequences

`BOB_SCREEN_MANIFEST` was captured against Bob's command approval prompt rather than a file-write approval prompt, and `KIMI_SCREEN_MANIFEST` rule 1 has not been re-captured against Kimi 0.40.1. `kimi-local/binary.ts` re-exports `BinaryDiscoveryDeps` solely for API symmetry with the claude, codex, and copilot binary modules.
