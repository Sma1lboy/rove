# Mod SDK reference

`@sma1lboy/rove-mod-sdk` is an optional zero-dependency TypeScript wrapper over the Rove mod env, CLI, and daemon socket contract (Node ≥ 18 or Bun). For non-JS mods, use the raw contract in [Writing Rove mods](./MOD-AUTHORING.md).

```bash
npm install @sma1lboy/rove-mod-sdk
# or
bun add @sma1lboy/rove-mod-sdk
```

## Context and settings

| Export | Signature | Purpose |
|---|---|---|
| `modContext` | `(env?) => ModContext` | Reads `ROVE_MOD_*` env; throws off-host |
| `modEvent` | `(env?) => ModEventEnvelope \| null` | Parses `ROVE_MOD_EVENT_JSON`; `null` outside events |
| `readSettings` | `(configDir) => Record<string, string>` | Reads `$ROVE_MOD_CONFIG_DIR/.env` |
| `setting` | `(configDir, key, fallback?) => string` | Reads one setting with fallback |

`ModContext` provides `modId`, `modRoot`, `configDir`, `stateDir`, `binPath`, `socketPath`, optional `homeDir`, plus entrypoint fields (`event`, `taskId`, `taskTitle`, `actionId`, `invokeCwd`, `entrypointId`).

Manifest `default` only pre-fills the Settings UI; `.env` stays empty until saved, so always pass a `fallback` to `setting()`. Booleans store as `"1"` or absent.

```ts
import { modContext, modEvent, setting } from "@sma1lboy/rove-mod-sdk"

const ctx = modContext()
const ev = modEvent()
const mode = setting(ctx.configDir, "YOU_EXAMPLE_MODE", "fast")
```

## CLI helpers

All helpers exec `$ROVE_BIN_PATH`, on Windows too, where it can be a `.js` file. Use them for portable callbacks; use `RoveSocket` only for live push channels.

| Export | Signature | Purpose |
|---|---|---|
| `rove` | `(args, opts?) => Promise<RoveRunResult>` | Raw CLI runner; resolves on non-zero exit |
| `roveJson` | `<T>(args, opts?) => Promise<T>` | Runs CLI and parses JSON stdout; throws on error |
| `notify` | `(title, body?, opts?) => Promise<RoveRunResult>` | Toast in every attached UI (`rove api notify`) |
| `dispatch` | `(taskId, prompt, opts?) => Promise<RoveRunResult>` | Sends text to a live session (`rove api dispatch`) |
| `listTasks` | `<T>(opts?) => Promise<T>` | Lists sessions as JSON (`rove api list --full`) |
| `openPane` | `(id, opts?) => Promise<RoveRunResult & { clients?: number }>` | Opens a `[[panes]]` split (`opts.taskId` targets session) |
| `promptUser` | `(title, opts?) => Promise<string \| null>` | Host input dialog; `null` on cancel/timeout/no UI |
| `setRowToken` | `(taskId, text, opts?) => Promise<boolean>` | Sets a session row badge; `false` if unsupported |
| `clearRowToken` | `(taskId, opts?) => Promise<boolean>` | Clears a session row badge |

**Options (`RoveRunOptions`):** `binPath` (defaults to `$ROVE_BIN_PATH`), `cwd` (hooks default to mod root, so pass `{ cwd: worktreePath }` for repo commands), `env`, and `timeoutMs` (default `30_000`; raise manifest `timeout_ms` first or the host kills the hook before `timeoutMs` fires).

**Result (`RoveRunResult`):** `{ code, stdout, stderr }` (stdout capped at 8 MB).

```ts
import { dispatch, listTasks, notify, openPane, promptUser } from "@sma1lboy/rove-mod-sdk"

await notify("My mod", "Starting")
const repo = await promptUser("Repo to watch?", { placeholder: "owner/repo", timeoutMs: 30_000 })
if (repo === null) process.exit(0)

const { tasks } = await listTasks<{ tasks: any[] }>()
if (tasks[0]) await dispatch(tasks[0].id, `watch ${repo}`)
await openPane("you.example.board", { taskId: tasks[0]?.id })
```

## Socket client (`RoveSocket`)

Newline-delimited JSON client for `$ROVE_SOCKET_PATH` (`RoveSocket`, `RoveSocketOptions`, `DaemonInfo`). Always subscribes with `role: "pane"` so mods never hold the daemon's GUI lifetime open.

| Member | Signature | Purpose |
|---|---|---|
| `.connect` | `(opts?: { socketPath?: string }) => Promise<void>` | Connects to `$ROVE_SOCKET_PATH` |
| `.request` | `<T>(name, payload?) => Promise<T>` | Raw daemon RPC request |
| `.invoke` | `<T>(verb, params?) => Promise<ApiEnvelope<T>>` | Runs a `rove api` verb in-process (absolute paths, no stdin) |
| `.subscribe` | `(handler, channels?) => Promise<void>` | Subscribes to broadcast channels (omit for all) |
| `.hello` | `() => Promise<DaemonInfo>` | Returns daemon `roveVersion`, `capabilities`, `apiVersion`, `homeDir` |
| `.onClose` | `(handler) => void` | Fires once on unexpected disconnect (not manual `.close()`) |
| `.close` | `() => void` | Closes socket |

Unknown channel names are silently ignored by older daemons; check `(await daemon.hello()).capabilities` to verify support.

**Surviving daemon restarts:** a pane's PTY outlives a daemon restart. On graceful shutdown the daemon sends `daemon.stopping` (`reason`: `"restart"` | `"stop"` | `"idle"` | `"socket-lost"`) and closes the socket. Register `.onClose()` to reconnect:

```ts
function connect(): void {
  const daemon = new RoveSocket()
  daemon.onClose(() => { live = false; frame(); setTimeout(connect, 1000) })
  daemon.connect()
    .then(() => daemon.subscribe(onEvent, ["task.snapshot"]))
    .then(() => { live = true; frame() })
    .catch(() => {})
}
```

`DAEMON_CHANNELS`: `task.snapshot`, `issue.snapshot`, `tabs.changed`, `active-task`, `update`, `engine-state`, `row.status`, `attention.inbox`, `dispatch.snapshot`, `gates`, `task.tokens`, `ui-prefs`, `keybindings`, `state`, `machines`, `connectors`, `task.jobs`, `worktree.changes`, `transcript.activity`, `session.deliver`, `tab.open`, `tab.close`, `tab.add`, `tab.rename`, `engine.lifecycle`, `engine.event`, `notice.event`, `panel.show`, `usage.snapshot`, `usage.context`, `ui.prompt`, `graphics.write`, `mod.ui`, `spaces`, `space.data`, `space.sessions`, `space.runs`, `space.check`, `space.ask`.

## Pane kit

Minimal terminal helper for `[[panes]]`: alternate screen, raw-mode keys, resize, and full-frame redraws.

| Export | Signature | Purpose |
|---|---|---|
| `Pane` | `new Pane(opts?: PaneOptions)` | Terminal page (`exitOnCtrlC` default `true`, `input`, `output`) |
| `parseKeys` | `(chunk) => Key[]` | Parses stdin chunk to `{ name, ctrl }` |

`Key.name` uses `enter`, `escape`, `tab`, `backspace`, `space`, `up`, `down`, `left`, `right`, or the printable character.

`Pane.draw(lines)` uses absolute cursor addressing: pass complete rows without embedded newlines, stay within `pane.cols` (accounting for CJK width), and redraw the full frame each update. `Pane.start()` clears the alt screen so login-shell output does not corrupt the first frame.

```ts
import { Pane } from "@sma1lboy/rove-mod-sdk"

const pane = new Pane()
pane.start()
const frame = () => pane.draw(["Hello Rove", `${pane.cols}x${pane.rows}`, "Press q to quit."])
pane.onKey((k) => { if (k.name === "q") pane.exit(0) })
pane.onResize(frame)
frame()
```

## Process helpers

Helpers for `[process]` entrypoints (contract and limits: [Mod process](./MOD-PROCESS.md)):

| Export | Signature | Purpose |
|---|---|---|
| `runMod` | `(opts?: RunModOptions) => Mod` | Starts stdio protocol (`input`, `output`, `onError`) |
| `Mod.pane` | `(id, title, tree) => void` | Opens or redraws one pane |
| `Mod.close` | `(id) => void` | Removes one pane |
| `Mod.on` | `(event, handler) => void` | Subscribes to mod event envelopes |
| `Box` | `(props: BoxProps) => ModBoxElement` | `direction`, `gap`, `padding`, `border`, `grow`, `tint`, `children` |
| `Text` | `(props \| string) => ModText` | `text`, `tone`, `bold`, `small`, `chip` |
| `Menu` | `(props) => ModMenuElement` | Popup with per-item `onPress` and optional `other.onSubmit(value)` |
| `Button` | `(props) => ModButtonElement` | `key`, `label`, `tone`, `onPress` |
| `Input` | `(props) => ModInputElement` | `key`, `placeholder`, `value`, `onSubmit(value)` |

Callbacks stay in your process; only JSON trees cross stdio. `@sma1lboy/rove-mod-sdk/contract` also exports `validateModTree` and `parseModUiPayload` for testing trees offline.

## Contract exports

Re-exported from `@sma1lboy/rove-mod-sdk/contract` (shared directly with the daemon so host and SDK cannot drift):

| Export | Kind | Meaning |
|---|---|---|
| `MOD_EVENT_NAMES` | `readonly string[]` | All subscribable mod events |
| `DAEMON_CHANNELS` | `readonly string[]` | All daemon broadcast channels |
| `ROVE_API_VERSION` | `number` | Verb contract version |
| `ModEventName` | type | Union of mod event names |
| `ModEventEnvelope` | type | `ROVE_MOD_EVENT_JSON` payload shape |
| `ModEventTask` | type | Embedded session block on events |
| `DaemonChannelName` | type | Union of broadcast channel names |
| `DaemonFrame` | type | Newline-delimited JSON socket frame |
| `ApiEnvelope` / `ApiErrorBody` / `ApiParams` | types | Shared `rove api` verb response and params |

`RowTokenOptions` and `RowTokenTone` are exported from the root `@sma1lboy/rove-mod-sdk` package alongside `setRowToken`.

## See also

- [Writing Rove mods](MOD-AUTHORING.md)
- [Mod events](MOD-EVENTS.md)
- [API reference](API.md)
