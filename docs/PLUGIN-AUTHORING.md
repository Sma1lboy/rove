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

## Ground rules

- Keep event hooks fast and silent; output is capped at 8 KB per run in `log.jsonl`.
- Every hook has a hard deadline (default 30 s for `startup`/`events`, 3 s for `shutdown`, override with `timeout_ms`) enforced by killing its process tree.
- Events are non-blocking observers; use engine-native hooks to gate or deny tool calls.

## In this section

- [Manifest and environment](PLUGIN-MANIFEST.md)
- [Events and calling back into Rove](PLUGIN-CALLBACKS.md)
- [Pages, dialogs and row tokens](PLUGIN-UI.md)
- [Mods](PLUGIN-MODS.md)

## See also

- [Plugin events](PLUGIN-EVENTS.md)
- [Plugin SDK](PLUGIN-SDK.md)
- [Plugin directory](PLUGIN-DIRECTORY.md)
- [API reference](API.md)
