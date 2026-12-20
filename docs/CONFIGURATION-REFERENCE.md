# Settings reference

Every key supported in `~/.config/rove/state.json`, with its valid values, default, and effect.

## Appearance

| Key | Values | Default | Effect |
|---|---|---|---|
| `theme.light` | theme name | `"claude"` | Light mode theme ([Themes](CONFIGURATION.md#themes)) |
| `theme.dark` | theme name | `"claude"` | Dark mode theme |
| `activeTheme` | theme name | none | Legacy fallback for unset light/dark themes |
| `themeMode` | `dark` \| `light` \| `auto` | `"dark"` | Active mode (`auto` tracks OS/terminal) |
| `transparentBackground` | boolean | `true` (`false` Win) | Let terminal background show through |
| `focusAccent` | `primary` \| `success` \| `info` | `"primary"` | Focused pane accent color |
| `appearance.splitStyle` | `box` \| `line` \| `rail` \| `rule` | `"line"` | Divider style between terminal splits |
| `sidebar.foldStyle` | `glyphs` \| `initials` \| `hairline` | `"glyphs"` | Folded rail session indicator |
| `appearance.workingBorder` | `flow` \| `still` | `"flow"` | Animated gradient border while working |
| `appearance.taskColors` | `on` \| `off` | `"on"` | Per-session hue on working borders |
| `appearance.glyphSet` | `braille` \| `starburst` \| `ascii` | `"braille"` | Status and spinner glyph set |
| `appearance.colorblind` | `off` \| `on` | `"off"` | Shift diff additions toward blue |
| `appearance.runningTitle` | `shimmer` \| `still` | `"shimmer"` | Shimmer active session titles in TUI |
| `sidebar.rowStyle` | `twoLine` \| `single` | `"twoLine"` | TUI sidebar session rows: a second line with engine · activity · age and a blank line between sessions, or the compact one-line rows |
| `appearance.statusMark` | `both` \| `engine` \| `dots` | `"both"` | Web: engine icon and/or status dots |
| `appearance.statusGlyph` | `dots` \| `moon` | `"dots"` | Web: dot matrix or moon phase mark |
| `appearance.sessionWave` | boolean | `true` | Web: opening wave on new sessions |
| `appearance.railFoldShowsActive` | boolean | `true` | Web: a collapsed sidebar group still lists its sessions that aren't idle |
| `appearance.monoFont` | font list (≤200 chars) | `""` | Web/Desktop terminal and code font |
| `appearance.uiFont` | font list (≤200 chars) | `""` | Web/Desktop interface font |
| `appearance.termFontSize` | integer `9`–`32` | `15` | Web/Desktop terminal font size (px) |
| `appearance.uiFontSize` | integer `11`–`20` | `14` | Web/Desktop interface body size (px) |
| `appearance.termFontWeight` | `400` \| `500` \| `600` | `400` | Web/Desktop terminal font weight |
| `appearance.termLineHeight` | integer `100`–`200` | `115` | Web/Desktop terminal line height, percent of the font size |
| `appearance.termLetterSpacing` | integer `0`–`8` | `0` | Web/Desktop extra pixels between terminal characters |
| `appearance.fontLigatures` | boolean | `true` | Web/Desktop: draw ligatures in terminals, diffs and code |
| `appearance.termCursorStyle` | `block` \| `bar` \| `underline` | `"block"` | Web/Desktop terminal cursor shape |
| `appearance.termCursorBlink` | boolean | `true` | Web/Desktop: the terminal cursor blinks |
| `web.rail.rowHeight` | integer `24`–`44` | `32` | Web/Desktop sidebar row height (px); touch screens keep their larger rows |
| `layout.narrowBelow` | columns `0`–`1000` | `70` | TUI single-pane width (`0` disables) |
| `locale` | `en` \| `zh` | `"en"` | Interface language |
| `hints.statusMark.seen` | boolean | `false` | Web: hides one-time engine-icon notice |
| `web.terminal.engine` | `ghostty` \| `xterm` | `"ghostty"` | Web: terminal renderer (Ghostty Worker default, xterm.js fallback) |
| `web.settings.style` | `window` \| `page` | `"window"` | Web: Settings opens as a window over the app, or as a full page |
| `hints.termEngine.seen` | boolean | `false` | Web: hides one-time Ghostty renderer notice |
| `web.rail.sort` | `activity` \| `recent` \| `attention` \| `name` \| `default` | `"recent"` | Web rail sort order (`t` cycles) |
| `web.rail.group` | `project` \| `state` \| `latest` | `"project"` | Web rail grouping mode |
| `web.rail.pins` | `string[]` | `[]` | Order of pinned sessions in the web rail's **Latest** view, as you dragged them |
| `web.rail.views` | `{ [groupId]: { group?, sort? } }` | `{}` | Web per-workspace group/sort overrides |
| `hints.keyboard.enabled` | boolean | `true` | Show keyboard shortcut hints |
| `hints.keyboard.prefixTapPresentation` | `local` \| `guide` | `"local"` | Prefix tap shows inline badges or guide |

`appearance.monoFont` overrides a theme's `fontFamily`; leaving it empty falls back to the theme, then `Rove Nerd Symbols`, `JetBrains Mono`, and system monospace. `JetBrains Mono`, `Fira Code` and `Maple Mono` come with Rove and need no install; Settings → Appearance lists them. Any other name has to be installed on the viewing device. `appearance.glyphSet: "starburst"` needs a font with Dingbats glyphs to avoid jitter.

## Editor

| Key | Values | Default | Effect |
|---|---|---|---|
| `editor.kind` | `auto` \| `vim` \| `nvim` \| `nano` \| `emacs` \| `custom` | `"auto"` | Terminal editor for files and `rove config` |
| `editor.customCommand` | command string | unset | Command for `custom` (e.g. `code -w`) |

In `editor.customCommand`, `{file}` expands to the quoted path and `{line}` expands to the requested line (default `1`), such as `code -w -g {file}:{line}`. Without `{file}`, the path is appended.

Set `ROVE_OPEN_EDITOR` (for example `ROVE_OPEN_EDITOR=zed`) to pick the GUI editor for opening a whole workspace (`o` or `ctrl+a` `o`). Otherwise Rove tries `code`, `cursor`, `windsurf`, `zed`, and the OS opener. Set `ROVE_FILETREE_WATCH=0` to disable live file watching in huge repositories.

## Engines

| Key | Values | Default | Effect |
|---|---|---|---|
| `engineFallback` | comma-separated engine IDs with optional `:model` | empty | Ordered [session handoff](./ENGINES.md#automatic-handoff) and [routine fallback](./ROUTINES-SESSIONS.md#engine-fallback) preferences |
| `defaultVendor` | engine id | `"claude"` | Fallback default engine |
| `lastActiveVendor` | engine id | unset | Last picked engine (outranks default) |
| `lastEnginePicks` | `{ "<engine>": { model?, modelEffort? } }` | unset | Last model and effort started on each engine from the TUI New session page; it opens with them |
| `engineCommand.<id>` | command string | built-in | Launch command override |
| `engineName.<id>` | string | built-in | Display name override |
| `engineIcon.<id>` | data URL (≤200 KB) | unset | Web/Desktop custom engine icon |
| `engineOrder` | `string[]` | unset | Picker order across all clients |
| `disabledEngineIds` | `string[]` | `[]` | Engines hidden from pickers |
| `customEngineIds` | `string[]` | `[]` | User-registered engine ids |
| `engineProtocol.<id>` | built-in id or `"acp"` | unset | Adapter borrowed by a custom engine |
| `engineProfiles` | `{ [name]: ProfileConfig }` | `{}` | Named engine profiles for isolated accounts, env vars, and settings overrides ([Engine profiles](ENGINES.md#engine-profiles)) |
| `engine.maxLiveSessions` | positive integer | unset | Max concurrent `rove api` engine sessions |
| `engine.idleEvictAbove` | positive integer | unset (off) | Above this many live engines, freeze and stop the least recently active safe ones ([Resume](SESSIONS-RESUME.md)) |
| `engine.idleEvictAfterMinutes` | integer `1`–`10080` | `30` | Quiet time before an engine can be evicted |
| `pty.restoreConcurrency` | integer `0`–`64` | `3` | Frozen tabs starting at once after a PTY host restart (`0` = no limit; read at PTY host start) |
| `pty.restoreStaggerMs` | integer `0`–`5000` | `120` | Gap between those starts |
| `engines.permissionBypass` | boolean | `true` | Pass engine skip-permissions flags |
| `autoRouting.<tier>.engine` | engine id | `"claude"` | Engine for `swift` / `standard` / `deep` |
| `autoRouting.<tier>.model` | model string | `sonnet` / `opus` / `fable` | Model for that tier |
| `autoRouting.<tier>.effort` | effort string | unset | Reasoning level for that tier |
| `autoRouting.classifier` | `off` \| `jev` \| URL | `"off"` | Classifier for `--tier auto` |
| `autoRouting.classifierThreshold` | number `0`–`1` | `0.5` | Minimum confidence to apply tier |
| `autoRouting.classifierTimeoutMs` | integer `200`–`60000` | `4000` | Classifier request timeout (ms) |
| `autoRouting.classifierModel` | string | `"jev-latest"` | Model id for `jev` |
| `autoRouting.classifierEndpoint` | URL | unset | Remembered custom classifier endpoint |
| `autoRouting.classifierKeyEnv` | env var name | `"TYPESAFE_API_KEY"` | Env var holding `jev` API key |
| `autoRouting.classifierCustomKeyEnv` | env var name | unset | Env var holding custom endpoint key |

Clear both `engineCommand.<id>` and `engineName.<id>` to reset an engine to its defaults. In the web and desktop apps, edit launch commands, icons, and engine order directly in **Settings → Engines**.

### Engine profiles

Each entry under `engineProfiles.<name>` accepts:

| Field | Type | Required | Effect |
|---|---|---|---|
| `vendor` | engine id | yes | Engine protocol this profile belongs to (e.g. `"claude"`, `"codex"`) |
| `description` | string | no | Optional label surfaced by `rove api engine-list` |
| `env` | `{ [KEY]: string }` | no | Extra environment variables exported when launching sessions with this profile |
| `settings` | JSON object | no | Key-level overrides merged into the engine's primary JSON settings file |
| `sharedSubdirs` | `string[]` | no | Override which subdirectories to symlink from the source config directory |
| `sourceDir` | path | no | Override the source config directory (supports `~/…`) |

See [Engine profiles](ENGINES.md#engine-profiles) for directory layout and `rove api add --profile` usage.

### The tier classifier

**When enabled, `autoRouting.classifier` sends the first 1,200 characters of your prompt to a third party (`https://api.typesafe.ai/v1/systemone` for `jev`, or your custom URL).** It stays `off` by default.

Configure it in **Settings → Auto routing** or in `state.json`:

```json
{
  "autoRouting.classifier": "jev",
  "autoRouting.classifierThreshold": 0.5,
  "autoRouting.classifierModel": "jev-latest"
}
```

```bash
export TYPESAFE_API_KEY=...
rove api add --repo ~/code/app --tier auto --prompt "find the memory leak"
```

Rove reads the key from the environment variable first, then `~/.rove/secrets.json` (written by **Settings → Auto routing**). On Windows, file permissions do not match POSIX `0600`, so keep sensitive keys in the environment if needed.

A custom endpoint receives `POST {"text": "…"}` and returns `{"tier": "swift|standard|deep", "confidence": 0.0–1.0}`. Plain `http://` is accepted only on loopback (`127.0.0.1`, `localhost`, `::1`). Custom endpoints send no `Authorization` header until you set `autoRouting.classifierCustomKeyEnv`. Any classifier failure or low-confidence result falls back cleanly to normal session creation.

## Terminal and tabs

| Key | Values | Default | Effect |
|---|---|---|---|
| `terminal.scrollbackRows` | integer `100`–`100000` | `1000` | Scrollback buffer for new terminals |
| `terminal.shell` | full path | login shell | Shell for new tabs and engine launches |
| `terminal.tmuxShim` | boolean | `false` | Answer `tmux` calls from engine sessions with Rove split panes ([tmux shim](CLI.md#tmux-shim)) |
| `chat.tabStrip.mode` | `always` \| `multipleOnly` \| `never` | `"never"` | Horizontal tab strip visibility |

`terminal.shell` falls back to `$SHELL`, then `zsh`, `bash`, or `sh` (on Windows it must be a POSIX shell such as Git Bash). Set it in **Settings → General → Default shell** in the web and desktop apps. Scrollback and shell changes apply to tabs opened afterwards.

## Usage

| Key | Values | Default | Effect |
|---|---|---|---|
| `usage.show` | `used` \| `left` | `"used"` | Show quota/context as used or remaining |
| `usage.claudeQuota` | boolean | `true` | Set to `false` to skip Claude Code subscription probes for all profiles, hide Claude quota and disable quota-based auto-resume |
| `usage.maskNames` | boolean | `false` | Mask account labels in quota views and popovers |

Cycle it in **Settings → General → Usage**. Warning colors stay unchanged.

## Attachments

| Key | Values | Default | Effect |
|---|---|---|---|
| `attachments.keepDays` | whole number | `30` | Days before unreferenced attachments purge (`0` keeps all) |

Attachments still referenced by a session prompt, issue, routine, or scheduled start are never deleted.

## Notifications

| Key | Values | Default | Effect |
|---|---|---|---|
| `notifications.toast.enabled` | boolean | `true` | In-app completion toasts |
| `notifications.sound.enabled` | boolean | `true` | Completion chime and OSC 9 desktop alert |
| `notifications.sound.volume` | number `0`–`1` | `0.4` | Chime volume (`0` is silent) |
| `notifications.crossTask.enabled` | boolean | `true` | Toasts for background sessions |
| `notifications.finished.enabled` | boolean | `true` | Alert on finished turns (off = approvals/errors only) |
| `notifications.mutedTasks` | `string[]` | `[]` | Muted session ids (right-click row to toggle) |

Error toasts always show even when completion toasts are disabled. See [Notifications and sound](CONFIGURATION-NOTIFICATIONS.md).

## Pull requests

| Key | Values | Default | Effect |
|---|---|---|---|
| `pr.refreshSeconds` | integer `30`–`3600` or `0` | `30` | Background PR/CI refresh interval (`0` pauses) |

Setting `0` stops `gh` polling and pauses CI-triggered toasts and Auto-fix CI until re-enabled. Edit via `rove config`; the daemon reloads it within 30 seconds.

## Files pane

| Key | Values | Default | Effect |
|---|---|---|---|
| `files.open` | boolean | `false` | Whether the Files pane is open (`ctrl+a` `z`) |

## Update channel

| Key | Values | Default | Effect |
|---|---|---|---|
| `update.channel` | `latest` \| `next` \| `nightly` | running build | Release track for `rove update` |
| `update.notify` | boolean | `true` | Show update chip when a newer build exists |
| `update.delayHours` | number | `0` | Hours to wait before showing update chip |
| `machines.autoUpdate` | boolean | `true` | Auto-update older registered remote machines |

Switch channels with `rove update --stable` / `--next` / `--nightly` or **Settings → General → Updates**.

## Worktree location

| Key | Values | Default | Effect |
|---|---|---|---|
| `worktree.basePath` | path | `~/.rove/worktrees` | Base directory for new local worktrees |
| `worktree.basePath.custom` | path | unset | Remembered custom worktree path |
| `worktree.cloneIgnored` | boolean | `true` | Clone ignored dirs into new worktrees (macOS) |
| `worktree.poolSize` | integer | `2` | Spare pre-warmed worktrees kept per workspace; `0` turns the pool off |
| `worktree.deleteBranch` | boolean | `false` | Delete merged local branch on TUI session delete |

`worktree.basePath` accepts an absolute path, `~`, or `$project_dir` as its first segment (for example `$project_dir/..` puts worktrees beside each repository). Only newly created sessions move; existing sessions keep their paths. Remote SSH worktrees always live under `<repo>/.rove/worktrees` on the remote host.

## Cloned ignored directories

On macOS APFS volumes, Rove copy-on-write clones `node_modules`, `.venv`, `target`, and `.build` from your main checkout into each new local worktree before `.rove/init.sh` runs.

| Setting | Location | Default | Effect |
|---|---|---|---|
| `worktree.cloneIgnored` | `state.json` | `true` | `false` disables cloning globally |
| `.rove/clone-dirs` | in repo | 4 defaults above | One dir name per line (`#` comments); replaces defaults |

A comment-only `.rove/clone-dirs` clones nothing for that repository. Only gitignored directories containing no tracked files on the same APFS volume are cloned. Default cloned directories do not block deleting a clean worktree without `--force`; custom names in `.rove/clone-dirs` still do.

## Pre-warmed worktrees

After Rove creates a session's worktree, it prepares spare checkouts of that workspace in the background (`worktree.poolSize`, default `2`, at most `8`; `0` turns it off, and the `ROVE_WORKTREE_POOL_SIZE` environment variable overrides the setting). The next new session takes one, switches it to its branch with `git checkout -B`, and starts without waiting for a full checkout. Spares sit in `<worktree root>/.rove-pool/` with their records in `~/.rove/worktree-pool/`.

A spare is used only for a local, single-repository session with no `--fork`, a new branch, and the default base (no base, the main checkout's branch, or `origin/HEAD`). Remote SSH, multi-repository, layerfs and directory sessions always check out the normal way. A spare that has a branch, uncommitted or untracked files, or belongs to another repository is deleted instead of used.

The daemon deletes spares older than 24 hours and any beyond the configured size every hour. `rove api worktree-reclaim` and `rove reset` delete all of them; `rove api worktree-usage` reports them under `pool`.

## Sidebar

| Key | Values | Default | Effect |
|---|---|---|---|
| `sidebar.archiveOnLastTabClose` | boolean | `false` | TUI: archive a worktree session when `ctrl+w` closes its last tab (shows an Undo toast); directory sessions already hide on last close |

Press `t` in the TUI sidebar to cycle sort order (`default` manual, `recent` newest, `attention`, `name`), saved in `activeSortMode`. Pinned sessions stay on top; reordering (`shift+m` or dragging) switches to manual order. Sidebar fold (`sidebar.collapsed`), width (`sidebar.width`), and parent collapse state (`sidebar.collapsedTasks` / `sidebar.openedTasks`) persist automatically.

## First-party mods

Kanban, Issues and Magpie ship with Rove, all off by default. Install them from the **Mods** page in the web/desktop sidebar, TUI **Settings → Mods**, or the CLI:

```bash
rove mod install kanban
rove mod install issues
rove mod install magpie
```

Magpie lets a bot run on any chat model in [Magpie](https://usemagpie.ai) on this computer, with Claude Code as the harness ([Bots on Magpie](./ENGINES.md#bots-on-magpie)). Installed ids live in `~/.rove/builtin-mods.json`. Uninstalling keeps your issue store on disk. See [Mod authoring](./MOD-AUTHORING.md).

## Provider gateway

Optional local loopback HTTP gateway inside `rove-daemon`, **disabled by default**. When enabled, headless `rove api` sessions and Routines share prioritized API providers with automatic `429`/`5xx` failover without exposing raw API keys to child processes.

| Key | Values | Default | Effect |
|---|---|---|---|
| `providerGateway.enabled` | boolean | `false` | Start loopback gateway |
| `providerGateway.host` | `"127.0.0.1"` \| `"::1"` | `"127.0.0.1"` | Loopback bind address |
| `providerGateway.port` | integer `0`–`65535` | `0` | Port (`0` picks an ephemeral port) |
| `providerGateway.injectMode` | `"headless"` \| `"off"` | `"headless"` | Auto-inject into `rove api` and Routines |
| `providerGateway.cooldownMs` | integer ms (`1000`–`3600000`) | `60000` | Base cooldown after `429`/`5xx`/timeout |
| `providerGateway.maxCooldownMs` | integer ms (`1000`–`3600000`) | `300000` | Max backoff / `Retry-After` cap |
| `providerGateway.requestTimeoutMs` | integer ms (`1000`–`600000`) | `120000` | Per-upstream timeout before failover |
| `providerGateway.providers` | array | `[]` | Prioritized upstream provider entries |

Each entry in `providerGateway.providers`:

| Field | Type | Required | Purpose |
|---|---|---|---|
| `id` | slug | yes | Unique provider name |
| `protocol` | `"anthropic"` \| `"openai"` | yes | Upstream wire protocol |
| `baseUrl` | URL | yes | `https://` (`http://` allowed on loopback only) |
| `models` | `string[]` | yes | Model patterns (exact, `prefix*`, or `*`) |
| `priority` | integer | no (`100`) | Lower runs first |
| `modelMap` | `{ [from]: to }` | no | Rewrite requested model id upstream |
| `keychainAccount` | string | no (`provider:<id>`) | macOS Keychain account name |
| `apiKeyEnv` | env var | no (`ROVE_GATEWAY_KEY_<ID>`) | Fallback env var for upstream key |
| `enabled` | boolean | no (`true`) | Disable without deleting |
| `extraHeaders` | `{ [k]: v }` | no | Non-secret headers (auth headers rejected) |

```json
{
  "providerGateway": {
    "enabled": true,
    "injectMode": "headless",
    "providers": [
      {
        "id": "primary-anthropic",
        "protocol": "anthropic",
        "baseUrl": "https://api.anthropic.com",
        "priority": 10,
        "models": ["claude-*"]
      }
    ]
  }
}
```

Store keys with `rove gateway set-key <id>` on macOS (Keychain service `rove-provider-gateway`), or export `ROVE_GATEWAY_KEY_<ID>` in the daemon environment on Linux and Windows. Rove rejects plaintext keys in `state.json`. The gateway translates between Anthropic `/v1/messages` and OpenAI `/v1/chat/completions` when needed, fails over on `429`/`5xx`/timeouts, and passes other `4xx` responses through. See [CLI → gateway](./CLI-COMMANDS.md#gateway).

## Pages

| Key | Values | Default | Effect |
|---|---|---|---|
| `pages.server` | `https://` origin | unset | The [artifact-share](https://github.com/Sma1lboy/artifact-share) server `rove api page-publish` sends to ([Sharing](./SHARING.md#pages)) |
| `pages.token` | string | unset | That server's publish token; `ROVE_PAGES_TOKEN` in the daemon environment overrides it |

## MCP server

Opt-in loopback HTTP MCP server inside `rove-daemon`, **disabled by default**. Exposes the live `rove api` registry over `POST /mcp` with Bearer token authentication (`~/.rove/mcp-token`, mode `0600`). Stdio mode (`rove mcp`) runs on demand without using these HTTP settings.

| Key | Values | Default | Effect |
|---|---|---|---|
| `mcp.enabled` | boolean | `false` | Start loopback HTTP MCP server |
| `mcp.host` | `"127.0.0.1"` \| `"::1"` | `"127.0.0.1"` | Loopback bind address |
| `mcp.port` | integer `0`–`65535` | `7879` | Listening port (`0` picks an ephemeral port) |
| `mcp.mode` | `"full"` \| `"standard"` \| `"readonly"` | `"full"` | Tool permission tier (`full` includes destructive verbs; `standard` blocks them; `readonly` allows reads only) |

Manage via `rove mcp enable|disable|status|token|config` or **Connectors → Local MCP server** in the web client. See [MCP server](./MCP.md).

## Bots

Optional custom Anthropic-compatible endpoint for Claude bots (configured in **Settings → Engines → Claude bots**; see [Bots → Headless engines](./BOTS-ENGINES.md#custom-endpoint-for-claude-bots)). The bearer token is stored in Rove's secrets file as `ROVE_BOT_AUTH_TOKEN`, never in `state.json`.

| Key | Values | Default | Effect |
|---|---|---|---|
| `bots.baseUrl` | `http://` or `https://` URL | unset | Endpoint for Claude bots; empty uses Claude Code sign-in |
| `bots.model` | model name | unset | Model name sent to `bots.baseUrl` |

## Machines

`machines` maps aliases to SSH hosts and E2B sandboxes. Manage entries with `rove machine` rather than by hand ([Machines](./MACHINES.md)).

| Field | Purpose |
|---|---|
| `host` | SSH host or `ssh_config` alias |
| `user` | Login user (omit for `ssh_config` default) |
| `port` | SSH port (omit for default) |
| `auth` | Key or keychain password reference |
| `identity` | Remote hostname, home dir, and daemon PID |
| `sockets` | Cached remote daemon and PTY socket paths |
| `addedAt` | Registration ISO timestamp |
| `sandbox` | `{ provider: "e2b", id, closeFailed? }` for E2B sandboxes; `closeFailed` is E2B's error when Rove could not kill it |

For E2B sandboxes, Rove checks `E2B_API_KEY` in the environment, then `<home>/.rove/e2b.json` (saved by `rove machine sandbox login e2b` or **Connectors → E2B**, mode `0600`), then `~/.env`.

## Experimental

Off by default and subject to change:

| Key | Effect |
|---|---|
| `experimental.remoteProjects` | Allow `rove add --remote` to register new SSH projects |
| `experimental.autoStatus` | Auto-move sessions between `in_progress` and `in_review` |
| `experimental.dispatcher` | Share repo field notes across new sessions |
| `experimental.layerfs` | Path to a LayerFS env file for `--workspace layerfs` (Linux; [Worktrees](./WORKTREES-LAYERFS.md)) |
