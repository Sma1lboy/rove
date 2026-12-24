# Writing Rove mods

A Rove mod is a directory with a `rove-mod.toml` manifest plus any executable commands (Bash, Node, Bun, Python, Rust, or a compiled binary). No SDK is required; the `rove` CLI and daemon socket are the API.

**Trust model:** mods run unsandboxed as your user. `rove mod install` and Settings → Marketplace preview `[[build]]`, `[[startup]]`, `[[actions]]`, `[[events]]`, `[[widgets]]`, and `models_command`, but not `[[shutdown]]`, `[[panes]]`, `[process]`, `[[pages]]`, `[[engines]]`, or `[[file_handlers]]`.

## Quick start

```bash
mkdir my-mod && cd my-mod
cat > rove-mod.toml <<'EOF'
id = "you.hello"
name = "Hello"
version = "0.1.0"
min_rove_version = "0.8.24"

[[events]]
on = "agent.turn-complete"
command = ["sh", "-c", "echo \"$ROVE_MOD_TASK_TITLE finished\" >> \"$ROVE_MOD_STATE_DIR/log\""]
EOF

rove mod link .            # register working directory
rove mod log you.hello     # inspect runs, exit codes, timing
```

After `link`, the running daemon picks up edits to `[[events]]`, `[[startup]]`, `[[shutdown]]`, `[[actions]]`, `[[panes]]`, and `[[settings]]` within half a second. Re-run `link` only if you move the folder or change `id` or `version`. Edits to `[[engines]]` require restarting the TUI or toggling the mod off and on in Settings → Mods.

To publish, push to a public GitHub repo with topic **`rove-mod`**. Users install with `rove mod install owner/repo[/subdir]` and update with `rove mod update --all` (preserving config and state). See [Mod directory](MOD-DIRECTORY.md).

## Optional TypeScript SDK

Install `@sma1lboy/rove-mod-sdk` (zero dependencies, Node ≥ 18 or Bun) for typed wrappers over the env, CLI, daemon socket, panes, row tokens, and mod processes:

```ts
import { modContext, modEvent } from "@sma1lboy/rove-mod-sdk"

const ctx = modContext()
const ev = modEvent()
```

Full module reference: [Mod SDK](MOD-SDK.md).

## Examples

Runnable examples live in `packages/rove-mod-sdk/examples/`:

![task-board](./assets/mods/task-board.gif)
*`[[panes]]` subscribed to `task.snapshot`.*

![contrib-engine](./assets/mods/contrib-engine.gif)
*`[[engines]]` adding a custom CLI with screen-state rules.*

![settings-demo](./assets/mods/settings-demo.gif)
*`[[settings]]` + `[[actions]]` rendered in Settings → Mods.*

![hello-events](./assets/mods/hello-events.gif)
*`[[events]]` reacting to `issue.changed`.*

![turn-notify](./assets/mods/turn-notify.gif)
*`[[events]]` + `notify()` raising a host toast.*

## Ground rules

- Keep event hooks fast and silent; output is capped at 8 KB per run in `log.jsonl`.
- Every hook has a hard deadline (default 30 s for `startup`/`events`, 3 s for `shutdown`, override with `timeout_ms`) enforced by killing its process tree.
- Events are non-blocking observers; use engine-native hooks to gate or deny tool calls.

## In this section

- [Manifest and environment](MOD-MANIFEST.md)
- [Events and calling back into Rove](MOD-CALLBACKS.md)
- [Pages, dialogs and row tokens](MOD-UI.md)
- [Mod process](MOD-PROCESS.md)
- [iPhone widgets](MOD-WIDGETS.md)
- [Spaces: a web page that keeps data](SPACES.md)

## See also

- [Mod events](MOD-EVENTS.md)
- [Mod SDK](MOD-SDK.md)
- [Mod directory](MOD-DIRECTORY.md)
- [API reference](API.md)
