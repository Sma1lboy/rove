# Configuration

Change most settings from the Settings dialog (`ctrl+a` `,`). Use this page when you want to edit `~/.config/rove/state.json` directly or check a key's default.

```bash
rove config          # open state.json in your editor
rove config --path   # print the path to state.json
```

## Where things live

| Path | Purpose | Edited by |
|---|---|---|
| `~/.config/rove/state.json` | Flat JSON preferences | Rove or you |
| `~/.rove/secrets.json` | Stored API keys (never printed) | Settings → Auto routing |
| `~/.rove/themes/` | User themes and [theme packages](./themes.md#theme-packages) | `rove theme add` or you |
| `~/.rove/attachments/` | Prompt and transcript attachments | Rove |
| `~/.rove/settings/keybindings.yaml` | Keybinding overrides | You or Settings → Keys |
| `<repo>/.rove/init.sh` | Per-workspace worktree setup script | Committed in repo |
| `<repo>/.rove/init-prompt.md` | Per-workspace initial prompt | Committed in repo |
| `<repo>/.rove/teardown.sh` | Cleanup before worktree removal | Committed in repo |
| `<repo>/.rove/pr-instructions.md` | Custom PR action prompt template | Committed in repo |
| `<repo>/.rove/clone-dirs` | Ignored dirs cloned into worktrees | Committed in repo |

Set `ROVE_HOME_DIR` to move the base directory under these paths. See [CLI → Where state lives](./CLI.md#where-state-lives).

### What an agent may edit

Ask a coding agent to edit themes or keybindings in plain language. Rove reloads both without a restart and ignores bad entries with a warning.

| File | Format | Verification |
|---|---|---|
| `~/.rove/themes/<name>.json` | [Themes](./themes.md#json-shape) | `rove theme list`, `rove theme use <name>` |
| `~/.rove/settings/keybindings.yaml` | [Keybindings](./KEYBINDINGS.md#customizing) | Settings → Keys lists overrides and warnings |

In the web and desktop apps, **Make one with an agent** (Appearance) and **Change them with an agent** (Keys) open a Scratch session pre-briefed on the format. Edit `state.json` yourself or through Settings rather than through an agent.

### Runtime path overrides

**Set all four variables together with `ROVE_HOME_DIR`.** Changing only `ROVE_HOME_DIR` leaves a second Rove talking to your main daemon or PTY host.

| Variable | Moves |
|---|---|
| `ROVE_DAEMON_SOCKET_PATH` | Daemon socket |
| `ROVE_DAEMON_PID_PATH` | Daemon pidfile |
| `ROVE_PTY_SOCKET_PATH` | PTY host socket (named pipe on Windows) |
| `ROVE_PTY_PID_PATH` | PTY host pidfile |

```bash
env ROVE_HOME_DIR=/tmp/scratch-home \
    ROVE_DAEMON_SOCKET_PATH=/tmp/scratch-home/daemon.sock \
    ROVE_DAEMON_PID_PATH=/tmp/scratch-home/daemon.pid \
    ROVE_PTY_SOCKET_PATH=/tmp/scratch-home/pty.sock \
    ROVE_PTY_PID_PATH=/tmp/scratch-home/pty.pid \
    rove daemon restart
```

See [Troubleshooting](TROUBLESHOOTING.md#rove-says-the-daemon-serves-a-different-home) if two instances collide.

## Editing settings

Saved edits to `state.json` apply live across running windows without a restart. Per-window layout (rail fold, width, Files pane) stays independent per window, and a few startup-only settings still need a restart.

To force an immediate reload in the TUI, open **Settings → Dev → Reload settings**. Rove ignores unknown keys, falls back to defaults on invalid values, and backs up invalid JSON to `state.json.corrupt-<timestamp>` instead of overwriting it.

## Settings reference

### Appearance

| Key | Values | Default | Effect |
|---|---|---|---|
| `theme.light` | theme name | `"claude"` | Light mode theme ([Themes](#themes)) |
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
| `appearance.statusMark` | `both` \| `engine` \| `dots` | `"both"` | Web: engine icon and/or status dots |
| `appearance.statusGlyph` | `dots` \| `moon` | `"dots"` | Web: dot matrix or moon phase mark |
| `appearance.sessionWave` | boolean | `true` | Web: opening wave on new sessions |
| `appearance.monoFont` | font list (≤200 chars) | `""` | Web/Desktop terminal and code font |
| `appearance.uiFont` | font list (≤200 chars) | `""` | Web/Desktop interface font |
| `appearance.termFontSize` | integer `9`–`32` | `13` | Web/Desktop terminal font size (px) |
| `appearance.uiFontSize` | integer `11`–`20` | `13` | Web/Desktop interface body size (px) |
| `web.rail.rowHeight` | integer `24`–`44` | `32` | Web/Desktop sidebar row height (px); touch screens keep their larger rows |
| `layout.narrowBelow` | columns `0`–`1000` | `70` | TUI single-pane width (`0` disables) |
| `locale` | `en` \| `zh` | `"en"` | Interface language |
| `hints.statusMark.seen` | boolean | `false` | Web: hides one-time engine-icon notice |
| `web.rail.sort` | `activity` \| `recent` \| `attention` \| `name` \| `default` | `"recent"` | Web rail sort order (`t` cycles) |
| `web.rail.group` | `project` \| `state` \| `latest` | `"project"` | Web rail grouping mode |
| `web.rail.views` | `{ [groupId]: { group?, sort? } }` | `{}` | Web per-workspace group/sort overrides |
| `hints.keyboard.enabled` | boolean | `true` | Show keyboard shortcut hints |
| `hints.keyboard.prefixTapPresentation` | `local` \| `guide` | `"local"` | Prefix tap shows inline badges or guide |

`appearance.monoFont` overrides a theme's `fontFamily`; leaving it empty falls back to the theme, then `Rove Nerd Symbols`, `JetBrains Mono`, and system monospace. `appearance.glyphSet: "starburst"` needs a font with Dingbats glyphs to avoid jitter.

### Editor

| Key | Values | Default | Effect |
|---|---|---|---|
| `editor.kind` | `auto` \| `vim` \| `nvim` \| `nano` \| `emacs` \| `custom` | `"auto"` | Terminal editor for files and `rove config` |
| `editor.customCommand` | command string | unset | Command for `custom` (e.g. `code -w`) |

In `editor.customCommand`, `{file}` expands to the quoted path and `{line}` expands to the requested line (default `1`), such as `code -w -g {file}:{line}`. Without `{file}`, the path is appended.

Set `ROVE_OPEN_EDITOR` (for example `ROVE_OPEN_EDITOR=zed`) to pick the GUI editor for opening a whole workspace (`o` or `ctrl+a` `o`). Otherwise Rove tries `code`, `cursor`, `windsurf`, `zed`, and the OS opener. Set `ROVE_FILETREE_WATCH=0` to disable live file watching in huge repositories.

### Engines

| Key | Values | Default | Effect |
|---|---|---|---|
| `defaultVendor` | engine id | `"claude"` | Fallback default engine |
| `lastActiveVendor` | engine id | unset | Last picked engine (outranks default) |
| `engineCommand.<id>` | command string | built-in | Launch command override |
| `engineName.<id>` | string | built-in | Display name override |
| `engineIcon.<id>` | data URL (≤200 KB) | unset | Web/Desktop custom engine icon |
| `engineOrder` | `string[]` | unset | Picker order across all clients |
| `disabledEngineIds` | `string[]` | `[]` | Engines hidden from pickers |
| `customEngineIds` | `string[]` | `[]` | User-registered engine ids |
| `engineProtocol.<id>` | built-in id or `"acp"` | unset | Adapter borrowed by a custom engine |
| `engine.maxLiveSessions` | positive integer | unset | Max concurrent `rove api` engine sessions |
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

#### The tier classifier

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

### Terminal and tabs

| Key | Values | Default | Effect |
|---|---|---|---|
| `terminal.scrollbackRows` | integer `100`–`100000` | `1000` | Scrollback buffer for new terminals |
| `terminal.shell` | full path | login shell | Shell for new tabs and engine launches |
| `chat.tabStrip.mode` | `always` \| `multipleOnly` \| `never` | `"never"` | Horizontal tab strip visibility |

`terminal.shell` falls back to `$SHELL`, then `zsh`, `bash`, or `sh` (on Windows it must be a POSIX shell such as Git Bash). Set it in **Settings → General → Default shell** in the web and desktop apps. Scrollback and shell changes apply to tabs opened afterwards.

### Usage

| Key | Values | Default | Effect |
|---|---|---|---|
| `usage.show` | `used` \| `left` | `"used"` | Show quota/context as used or remaining |

Cycle it in **Settings → General → Usage**. Warning colors stay unchanged.

### Attachments

| Key | Values | Default | Effect |
|---|---|---|---|
| `attachments.keepDays` | whole number | `30` | Days before unreferenced attachments purge (`0` keeps all) |

Attachments still referenced by a session prompt, issue, routine, or scheduled start are never deleted.

### Notifications

| Key | Values | Default | Effect |
|---|---|---|---|
| `notifications.toast.enabled` | boolean | `true` | In-app completion toasts |
| `notifications.sound.enabled` | boolean | `true` | Completion chime and OSC 9 desktop alert |
| `notifications.sound.volume` | number `0`–`1` | `0.4` | Chime volume (`0` is silent) |
| `notifications.crossTask.enabled` | boolean | `true` | Toasts for background sessions |
| `notifications.finished.enabled` | boolean | `true` | Alert on finished turns (off = approvals/errors only) |
| `notifications.mutedTasks` | `string[]` | `[]` | Muted session ids (right-click row to toggle) |

Error toasts always show even when completion toasts are disabled. See [Notifications and sound](#notifications-and-sound).

### Pull requests

| Key | Values | Default | Effect |
|---|---|---|---|
| `pr.refreshSeconds` | integer `30`–`3600` or `0` | `30` | Background PR/CI refresh interval (`0` pauses) |

Setting `0` stops `gh` polling and pauses CI-triggered toasts and Auto-fix CI until re-enabled. Edit via `rove config`; the daemon reloads it within 30 seconds.

### Files pane

| Key | Values | Default | Effect |
|---|---|---|---|
| `files.open` | boolean | `false` | Whether the Files pane is open (`ctrl+a` `z`) |

### Update channel

| Key | Values | Default | Effect |
|---|---|---|---|
| `update.channel` | `latest` \| `next` \| `nightly` | running build | Release track for `rove update` |
| `update.notify` | boolean | `true` | Show update chip when a newer build exists |
| `update.delayHours` | number | `0` | Hours to wait before showing update chip |
| `machines.autoUpdate` | boolean | `true` | Auto-update older registered remote machines |

Switch channels with `rove update --stable` / `--next` / `--nightly` or **Settings → General → Updates**.

### Worktree location

| Key | Values | Default | Effect |
|---|---|---|---|
| `worktree.basePath` | path | `~/.rove/worktrees` | Base directory for new local worktrees |
| `worktree.basePath.custom` | path | unset | Remembered custom worktree path |
| `worktree.cloneIgnored` | boolean | `true` | Clone ignored dirs into new worktrees (macOS) |
| `worktree.deleteBranch` | boolean | `false` | Delete merged local branch on TUI session delete |

`worktree.basePath` accepts an absolute path, `~`, or `$project_dir` as its first segment (for example `$project_dir/..` puts worktrees beside each repository). Only newly created sessions move; existing sessions keep their paths. Remote SSH worktrees always live under `<repo>/.rove/worktrees` on the remote host.

### Cloned ignored directories

On macOS APFS volumes, Rove copy-on-write clones `node_modules`, `.venv`, `target`, and `.build` from your main checkout into each new local worktree before `.rove/init.sh` runs.

| Setting | Location | Default | Effect |
|---|---|---|---|
| `worktree.cloneIgnored` | `state.json` | `true` | `false` disables cloning globally |
| `.rove/clone-dirs` | in repo | 4 defaults above | One dir name per line (`#` comments); replaces defaults |

A comment-only `.rove/clone-dirs` clones nothing for that repository. Only gitignored directories containing no tracked files on the same APFS volume are cloned. Default cloned directories do not block deleting a clean worktree without `--force`; custom names in `.rove/clone-dirs` still do.

### Sidebar

Press `t` in the TUI sidebar to cycle sort order (`default` manual, `recent` newest, `attention`, `name`), saved in `activeSortMode`. Pinned sessions stay on top; reordering (`shift+m` or dragging) switches to manual order. Sidebar fold (`sidebar.collapsed`), width (`sidebar.width`), and parent collapse state (`sidebar.collapsedTasks` / `sidebar.openedTasks`) persist automatically.

### First-party mods

Kanban and Issues ship with Rove, both off by default. Install them from the **Mods** page in the web/desktop sidebar, TUI **Settings → Plugins**, or the CLI:

```bash
rove plugin install kanban
rove plugin install issues
```

Installed ids live in `~/.rove/builtin-mods.json`. Uninstalling keeps your issue store on disk. See [Plugin authoring](./PLUGIN-AUTHORING.md#mods).

### Provider gateway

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

Store keys with `rove gateway set-key <id>` on macOS (Keychain service `rove-provider-gateway`), or export `ROVE_GATEWAY_KEY_<ID>` in the daemon environment on Linux and Windows. Rove rejects plaintext keys in `state.json`. The gateway translates between Anthropic `/v1/messages` and OpenAI `/v1/chat/completions` when needed, fails over on `429`/`5xx`/timeouts, and passes other `4xx` responses through. See [CLI → gateway](./CLI.md#gateway).

### Machines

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
| `sandbox` | `{ provider: "e2b", id }` for E2B sandboxes |

For E2B sandboxes, Rove checks `E2B_API_KEY` in the environment, then `<home>/.rove/e2b.json` (saved by `rove machine sandbox login e2b` or **Connectors → E2B**, mode `0600`), then `~/.env`.

### Experimental

Off by default and subject to change:

| Key | Effect |
|---|---|
| `experimental.remoteProjects` | Allow `rove add --remote` to register new SSH projects |
| `experimental.autoStatus` | Auto-move sessions between `in_progress` and `in_review` |
| `experimental.dispatcher` | Share repo field notes across new sessions |
| `experimental.layerfs` | Path to a LayerFS env file for `--workspace layerfs` (Linux; [Worktrees](./WORKTREES.md#layerfs-tasks-experimental)) |

## Themes

Rove bundles four themes (`claude`, `conductor`, `skylight`, `tokyonight`) with ten more hosted at [rove.run/themes](https://rove.run/themes). Pick light and dark themes in **Settings → Appearance** or switch from the CLI:

```bash
rove theme list
rove theme add https://rove.run/themes/gruvbox.json --use
rove theme use claude
rove theme remove gruvbox
```

All running TUI and web windows redraw live without a reload. See [Themes](./themes.md).

## Keybindings

Edit `~/.rove/settings/keybindings.yaml` (or record bindings in **Settings → Keys**). Changes reload live with warnings shown in Settings. Direct overrides replace a binding's chord list (`null` or `[]` unbinds it); platform blocks (`darwin:`, etc.) override per chord; `plugins:` binds chords to plugin actions and panes. Full reference: [Keybindings](./KEYBINDINGS.md).

## Notifications and sound

Rove reports three severity levels: `done` (green), `needs_input` (yellow), and `error` (red). Yellow and red outrank green.

- **Toasts:** 4.5-second in-app popups. Error toasts always appear.
- **Desktop notifications:** OSC 9 terminal notifications (iTerm2, kitty, WezTerm, Ghostty), including over SSH; controlled by `notifications.sound.enabled`.
- **Sound:** Plays a chime through the first available system player (`ffplay`, `mpv`, `afplay`, `aplay`, etc.) at `notifications.sound.volume`.

To silence one noisy session while keeping its unread dot, right-click its sidebar row and choose **Mute notifications**.

## Custom engines

Built-in engines are `claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, and `omp` (plus 15 shipped contrib engines detected on `PATH`). Add any other CLI in **Settings → Engines → + Add engine** or in `state.json`:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

Use lowercase slugs (`a-z`, `0-9`, `-`, `_`) for ids. Set `engineProtocol.<id>` to a built-in engine id (`claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, `omp`) or `"acp"` to borrow its transcript, trust, and activity adapter; omit it for generic launch-only mode. See [Engines](./ENGINES.md).

## Claude Code plugin

Use either Rove's default settings hooks or the Claude Code plugin, not both:

- **Default:** Rove writes activity hooks into `~/.claude/settings.json` (or `<CLAUDE_CONFIG_DIR>/settings.json`) and installs the skill with `rove skill install`.
- **Claude Code plugin:** Bundles hooks and skill together with no `PATH` dependency:

```text
/plugin marketplace add Sma1lboy/rove
/plugin install rove@rove
```

If you used Rove before installing the plugin, remove the duplicate settings hooks once:

```bash
rove hook cleanup
```

Also delete any older `~/.claude/skills/rove` copy so only the plugin's skill remains. Disabling the plugin automatically restores settings-managed hooks on the next Rove launch.

## Per-repo init

**`.rove/init.sh` runs automatically under your account when you create a worktree in that repository.** Inspect it before opening an untrusted repo.

Commit these optional files under `<repo>/.rove/` (they override `rove repo set`):

- **`.rove/init.sh`:** Runs once in each new worktree before the engine starts (for example `bun install`).
- **`.rove/init-prompt.md`:** Sent as the engine's first message (must be non-empty).
- **`.rove/teardown.sh`:** Best-effort cleanup (60-second limit) run right before Rove removes a worktree.
- **`.rove/pr-instructions.md`:** Prompt template for the PR action (`{{branch}}`, `{{targetBranch}}`, `{{dirtyCountSentence}}`, `{{upstreamSentence}}`).
