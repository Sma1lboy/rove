# Writing Rove plugins

A Rove plugin is a directory with a `rove-plugin.toml` manifest plus any executable commands (Bash, Node, Bun, Python, Rust, or a compiled binary). No SDK is required; the `rove` CLI and daemon socket are the API.

**Trust model:** plugins run unsandboxed as your user. `rove plugin install` and Settings → Marketplace preview `[[build]]`, `[[startup]]`, `[[actions]]`, `[[events]]`, and `models_command`, but not `[[shutdown]]`, `[[panes]]`, `[mod]`, `[[pages]]`, `[[engines]]`, or `[[file_handlers]]`.

## Quick start

```bash
mkdir my-plugin && cd my-plugin
cat > rove-plugin.toml <<'EOF'
id = "you.hello"
name = "Hello"
version = "0.1.0"
min_rove_version = "0.8.24"

[[events]]
on = "agent.turn-complete"
command = ["sh", "-c", "echo \"$ROVE_PLUGIN_TASK_TITLE finished\" >> \"$ROVE_PLUGIN_STATE_DIR/log\""]
EOF

rove plugin link .            # register working directory
rove plugin log you.hello     # inspect runs, exit codes, timing
```

After `link`, the running daemon picks up edits to `[[events]]`, `[[startup]]`, `[[shutdown]]`, `[[actions]]`, `[[panes]]`, and `[[settings]]` within half a second. Re-run `link` only if you move the folder or change `id` or `version`. Edits to `[[engines]]` require restarting the TUI or toggling the plugin off and on in Settings → Plugins.

To publish, push to a public GitHub repo with topic **`rove-plugin`**. Users install with `rove plugin install owner/repo[/subdir]` and update with `rove plugin update --all` (preserving config and state). See [Plugin directory](PLUGIN-DIRECTORY.md).

## Optional TypeScript SDK

Install `@sma1lboy/rove-plugin-sdk` (zero dependencies, Node ≥ 18 or Bun) for typed wrappers over the env, CLI, daemon socket, panes, row tokens, and mods:

```ts
import { pluginContext, pluginEvent } from "@sma1lboy/rove-plugin-sdk"

const ctx = pluginContext()
const ev = pluginEvent()
```

Full module reference: [Plugin SDK](PLUGIN-SDK.md).

## Examples

Runnable examples live in `packages/rove-plugin-sdk/examples/`:

![task-board](./assets/plugins/task-board.gif)
*`[[panes]]` subscribed to `task.snapshot`.*

![contrib-engine](./assets/plugins/contrib-engine.gif)
*`[[engines]]` adding a custom CLI with screen-state rules.*

![settings-demo](./assets/plugins/settings-demo.gif)
*`[[settings]]` + `[[actions]]` rendered in Settings → Plugins.*

![hello-events](./assets/plugins/hello-events.gif)
*`[[events]]` reacting to `issue.changed`.*

![turn-notify](./assets/plugins/turn-notify.gif)
*`[[events]]` + `notify()` raising a host toast.*

## Manifest reference

```toml
id = "you.example"                        # letters/digits/./:/_/-
name = "Example"
version = "0.1.0"
min_rove_version = "0.8.24"
description = "…"                         # optional
icon = "icon.svg"                         # optional SVG under 32 KB
platforms = ["macos", "linux", "windows"] # optional; item-level overrides allowed

[[build]]                                 # runs on GitHub install (skipped by link)
command = ["npm", "install"]

[[startup]]                               # once per daemon start; default timeout 30s
command = ["node", "restore.js"]
timeout_ms = 30000                        # 100..600000

[[shutdown]]                              # at daemon stop; default timeout 3s
command = ["node", "flush.js"]

[[actions]]                               # rove plugin action invoke you.example.greet [args…]
id = "greet"                              # local id, no dots
title = "Say hello"
command = ["sh", "greet.sh"]

[[events]]                                # async observer (see Event catalog)
on = "agent.turn-complete"
command = ["sh", "notify.sh"]

[[panes]]                                 # terminal pane in session worktree
id = "board"
title = "Board"
placement = "split"                       # split (default) | tab
command = ["node", "$ROVE_PLUGIN_ROOT/board.js"]

[[pages]]                                 # experimental TUI React page on the rail
id = "board"
title = "Board"
entry = "page.tsx"
order = 40                                # built-ins sit at 10/20/30
action = "kanban.open"                    # optional chord claim

[mod]                                     # long-lived TUI + web UI process
command = ["bun", "mod.ts"]

[[settings]]                              # rendered in Settings → Plugins, saved to .env
key = "YOU_EXAMPLE_MODE"
label = "Mode"
type = "enum"                             # string | number | boolean | enum | secret
options = ["fast", "fancy"]
default = "fast"                          # UI pre-fill only; pass fallback when reading

[[file_handlers]]                         # claim Files-pane opens by filename regex
pattern = "\\.(png|jpg)$"
action = "greet"

[[engines]]                               # contribute a coding CLI
id = "aider"                              # cannot shadow built-in or shipped engines
name = "Aider"
command = ["aider"]
# process_names = ["aider-core"]
# first_message_delivery = "paste"        # argv (default) | paste
# model_flag = "--model"
# models_command = ["aider", "--list-models"]  # 1 id or id<TAB>label per line, cached 15m
# permission_bypass_flag = "--yes-always"
# protocol = "acp"                        # Agent Client Protocol over stdio

[engines.identity]
short_name = "Aider"

[[engines.rules]]                         # screen-state rules, first match wins
state = "blocked"                         # blocked | working | idle
all = ["(y)es/(n)o"]                      # also: any = [...], line_regex = [...], bottom_lines = 12
```

- `command` is direct argv (no shell) for `build`, `startup`, `shutdown`, `actions`, and `events`. `[[panes]]` runs through the user's login shell (`$ROVE_PLUGIN_ROOT` expands, cwd is the session worktree).
- `platforms` accepts `macos`, `linux`, `windows`. Unsupported plugins stay listed in Settings as `not supported on this platform`.
- `[[settings]]` keys must be plain env var names and cannot be process-steering vars (`PATH`, `HOME`, `SHELL`, `LD_*`, `DYLD_*`, `NODE_OPTIONS`, `BASH_ENV`, `GIT_SSH_COMMAND`, `EDITOR`, `PAGER`). Use `type = "secret"` to mask tokens.

## Event catalog

Events are async observers; your command cannot block or alter what happened. The JSON envelope arrives in `ROVE_PLUGIN_EVENT_JSON`. Full schemas and engine coverage live in [Plugin events](PLUGIN-EVENTS.md).

| Event | Fires when | Key `detail` fields |
|---|---|---|
| `task.created` / `task.deleted` | Session added or removed | — |
| `task.changed` | Watched session field changed | `fields`, `from`, `to` |
| `task.landed` | Session branch merged | `strategy`, `landedOn`, `commit` |
| `task.pr-changed` | PR state or checks changed | `from`, `to` |
| `worktree.created` | Session worktree materialized | — |
| `issue.changed` | Local issue created, edited, deleted | `repo`, `op` |
| `note.filed` | Field note filed (`rove api note`) | `repo`, `author`, `text`, `persisted` |
| `message.delivered` | Text dispatched toward live session | `source`, `tabId`, `length`, `clients` |
| `attention.handled` | Inbox item dismissed or read | `how`, `tabId` |
| `automation.dispatched` / `skipped` / `failed` | Routine run finished | `automationId`, `name`, `status`, `error` |
| `quota.exhausted` / `quota.resumed` | Rate-limit auto-resume armed or fired | `vendor`, `resumeAt` / `delivered` |
| `session.exited` | Hosted PTY crashed abnormally | `tabId`, `pid`, `code`, `signal`, `tail` |
| `plugin.enabled` / `plugin.disabled` | Your plugin toggled in registry | `pluginId` |
| `task.opened` | User selected a session (TUI) | — |
| `file.will-open` / `opened` / `closed` | Files-pane open or close (TUI) | `path`, `via`, `title` |
| `tab.opened` / `tab.closed` | Terminal tab opened or closed (TUI) | `tabId`, `kind`, `title`, `vendor` |
| `agent.running` / `idle` / `turn-complete` / `permission-needed` / `rate-limited` / `error` | Deduped activity state transitions | `tabId` |
| `agent.rate-limit-recovered` | First completed turn after rate limit | `limitedAt`, `limitedForMs` |
| `session.start` / `session.end` | Engine session start/end hooks | — |
| `turn.prompt` / `complete` / `failed` / `interrupted` | Turn lifecycle hooks | `turn`, `failure` |
| `tool.pre` / `tool.post` / `tool.failed` | Engine tool calls (installed only if subscribed) | `tool.name`, `tool.id` |
| `attention.permission` / `attention.question` | Engine blocked on human | `waiting` |
| `context.pre-compact` / `post-compact` | Context compaction | `compact.trigger` |
| `subagent.start` / `subagent.stop` | Nested subagent lifecycle | `subagent.type`, `subagent.id` |

## Environment contract

Every plugin command receives these variables (config `.env`, state dir, and `log.jsonl` are `0600`/`0700`):

| Variable | Meaning |
|---|---|
| `ROVE_BIN_PATH` | Rove binary to exec for callbacks |
| `ROVE_SOCKET_PATH` | Daemon unix socket for raw JSON requests |
| `ROVE_HOME_DIR` | Non-default Rove home (pass through to child calls) |
| `ROVE_PLUGIN_ID`, `ROVE_PLUGIN_ROOT` | Plugin id and install directory (read-only) |
| `ROVE_PLUGIN_CONFIG_DIR` | User config dir (`.env`); survives updates |
| `ROVE_PLUGIN_STATE_DIR` | Durable plugin state dir; survives updates |
| `ROVE_PLUGIN_EVENT`, `ROVE_PLUGIN_EVENT_JSON` | Event name (`startup`/`shutdown`/`mod`) and envelope |
| `ROVE_PLUGIN_TASK_ID`, `ROVE_PLUGIN_TASK_TITLE` | Target session id and title (panes omit title) |
| `ROVE_PLUGIN_ACTION_ID`, `ROVE_PLUGIN_INVOKE_CWD` | Invoked action id and caller cwd |
| `ROVE_PLUGIN_ENTRYPOINT_ID` | Pane entrypoint id (cwd is session worktree) |

Never store durable state inside `ROVE_PLUGIN_ROOT`; updates replace that directory.

## Calling back into Rove

Prefer execing `"$ROVE_BIN_PATH"` for portability:

```bash
"$ROVE_BIN_PATH" api add --repo <dir> --title T --prompt "…"
"$ROVE_BIN_PATH" api dispatch --task-id ID --prompt "…"
"$ROVE_BIN_PATH" api notify --title "Done"
"$ROVE_BIN_PATH" api prompt --title "URL?"                  # host input dialog
"$ROVE_BIN_PATH" plugin pane open you.example.board --task ID
```

`plugin pane open` prints `{ ok, clients, pane, taskId, title }`; `clients: 0` means no attached UI opened the split.

For push channels, connect to `ROVE_SOCKET_PATH` with newline-delimited JSON (`RoveSocket` in the SDK). Call `hello` to inspect the running daemon's `roveVersion`, supported `capabilities` (channel list), `protocolVersion`, and `homeDir`.

## Pages (experimental)

A `[[pages]]` entry renders a React page directly inside the TUI process on the sidebar rail. Use classic JSX pragmas (`@jsxRuntime classic`, `@jsx h`) so Bun resolves `react` and `@opentui/*` from the TUI:

```tsx
/** @jsxRuntime classic */
/** @jsx h */
import { createElement as h } from "react"

export default function page(host) {
  return function BoardPage(props) {
    const { theme } = host.theme.useTheme()
    host.keymap.useBindings(() => ({
      enabled: props.focused,
      bindings: [...host.keymap.pageCloseBindings(props.onClose)],
    }))
    return <text fg={theme.textMuted}>Nothing yet</text>
  }
}
```

`host` exposes `i18n`, `theme`, `keymap`, `notifications`, `dialog`, `ui`, `layout`, `text`, `paths`, `projects`, `tasks`, `engines`, `attachments`, and `issues`. Page props include `orchestrator`, `focused`, `onClose`, `onOpenTask(taskId)`, `selectedTask`, and `engineStates`. `action` may claim `kanban.open`, `automations.open`, or `workItems.open` (lowest `order` wins). Code changes require a TUI restart.

## Interaction surfaces

- **Keybindings:** users bind chords in `~/.rove/settings/keybindings.yaml` (`plugins: { ctrl+b: pane:you.example.board, f6: action:you.example.greet }`). Rove ships no default plugin chords.
- **Activity reporting:** wrappers can emit precise engine state via `rove api engine-report --kind turn-complete --engine <id>`.
- **Host prompt dialog:** `rove api prompt --title "…"` (`promptUser()`) opens a native prompt in attached TUI and web clients.
- **CLI helpers:** `rove plugin action invoke`, `rove plugin pane open`, `rove plugin log`, `rove plugin config-dir`.

## Task-row tokens

Paint a short status badge directly on a session's sidebar or board row:

```bash
"$ROVE_BIN_PATH" api row-token --task-id ID --text "@ana" --tone info --ttl 600
"$ROVE_BIN_PATH" api row-token --task-id ID --clear
```

```ts
import { setRowToken } from "@sma1lboy/rove-plugin-sdk"
await setRowToken(taskId, "@ana", { key: "claim", ttlSeconds: 600, tone: "info" })
```

- **TTL by default:** tokens expire automatically (default `60` s, clamped `1` s–`1` h) and live in memory only, so crashed plugins leave no stale badges. Re-write with the same `--key` to renew.
- **Persistent labels:** pass `--keep` to save a non-expiring label on disk until cleared or the session is deleted.
- **Limits:** max 24 characters (whitespace collapsed), max 2 slots per plugin per session.
- **Semantic tones:** `info`, `success`, `warning`, `error`, `muted` (styled by the active theme). Plugins cannot overwrite host-owned columns (group, PR chip, spinner, title, branch).

## Mods

A `[mod]` is a long-lived process that draws native UI **element trees** simultaneously in both the TUI and web client. Pick a mod over `[[pages]]` whenever your UI must work in the browser too.

```ts
import { Box, Button, Text, runMod } from "@sma1lboy/rove-plugin-sdk"

const mod = runMod()
let count = 0
function draw(): void {
  mod.pane("main", "Counter", Box({
    direction: "row",
    gap: 2,
    children: [
      Text({ text: `Count: ${count}`, bold: true }),
      Button({ key: "inc", label: "+1", tone: "success", onPress: () => { count++; draw() } }),
    ],
  }))
}
draw()
```

Call `mod.pane(id, title, tree)` to draw or update, `mod.close(id)` to close, and `mod.on(event, fn)` to receive plugin events. While any pane is open, the mod appears in the sidebar rail under its manifest `name`.

| Element | Props |
|---|---|
| `box` | `direction` (`row`/`column`), `gap`, `padding` (`0`–`3`), `border`, `grow`, `tint`, `children` |
| `text` | `text`, `tone`, `bold`, `small`, `chip` |
| `button` | `key` (unique), `label` (≤40 chars), `tone` |
| `input` | `key` (unique), `placeholder`, `value` (Enter submits and clears) |

- **Limits:** max 8 panes per mod, max 400 elements per tree, max depth 12. Invalid trees keep the last valid frame and log errors to `rove plugin log <id>`.
- **Raw stdio protocol (any language):** write JSON lines to stdout (`pane`, `close`, `subscribe`), read JSON lines from stdin (`press`, `submit`, `event`), and log diagnostics to stderr.
- **Lifecycle:** crashed mods restart with 1 s–30 s backoff; saving the entry file named in `command` reloads the mod within a second.

## Ground rules

- Keep event hooks fast and silent; output is capped at 8 KB per run in `log.jsonl`.
- Every hook has a hard deadline (default 30 s for `startup`/`events`, 3 s for `shutdown`, override with `timeout_ms`) enforced by killing its process tree.
- Events are non-blocking observers; use engine-native hooks to gate or deny tool calls.

## See also

- [Plugin events](PLUGIN-EVENTS.md)
- [Plugin SDK](PLUGIN-SDK.md)
- [Plugin directory](PLUGIN-DIRECTORY.md)
- [API reference](API.md)
