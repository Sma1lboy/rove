# Pick an engine

Choose the engine when you start a session. Rove remembers your last pick for the next one.

![The New session engine picker showing available CLIs alongside model and reasoning effort selectors](assets/sessions/tui-engine-picker.png)

| Where | How |
|---|---|
| TUI and web | The engine chip on the New session page |
| A session you have | `v` on its sidebar row, or [Change engine](ENGINES-CHANGE.md) |
| Shell | `rove api add --command codex --prompt "Fix the flaky login test"` |

Without a pick, Rove uses the default from **Settings → Engines**, then Claude Code.

## An engine is missing from the list

New session shows only engines that are installed and switched on. Custom engines always show. When none is installed, the web and the desktop app list the ones Rove can install, with **Install** under the message box.

Open **Settings → Engines**. On the web and in the desktop app, engines that are not installed sit under **Not installed**; the default engine stays in the list. **Install** runs the vendor's own installer, and Rove finds the engine without a restart. IBM Bob, and Crush outside Windows, come only through npm and need Node.js first. If an install fails, the row shows what the installer said and offers the same command in a terminal. The terminal UI leaves them out.

To check from a shell:

```bash
rove api engine-list --status --pretty
```

## Change the launch command

Set the command in **Settings → Engines** or in `state.json`:

```json
{ "engineCommand.claude": "claude --model opus" }
```

It runs in your login shell, so aliases and functions work.

- **After a normal exit** such as `/exit`, you get a shell in the same folder. `F5` in the TUI starts the engine again.
- **After a crash**, a banner offers **Retry**, **Settings → Engines** and **Continue in another engine**.
- **`ctrl+z`** suspends the engine and `fg` brings it back, on macOS and Linux.

## Engine updates

Rove turns off Codex's update question at startup, because it would swallow your first message. Update Codex yourself, for example with `npm i -g @openai/codex`. **Settings → Engines** and `rove doctor` show the installed versions.

## See also

- [Model and reasoning effort](ENGINES-EFFORT.md)
- [Permission prompts](ENGINES-PERMISSIONS.md)
- [Supported engines](ENGINES-CATALOG.md)
- [Custom engines](ENGINES-CUSTOM.md)
