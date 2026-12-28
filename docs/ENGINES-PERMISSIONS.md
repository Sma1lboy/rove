# Permission prompts

**By default, Rove starts engines with permission prompts off**, so agents run commands and edit files without asking you. That is what lets sessions work while you are away.

![Settings, Engines: the Permissions section with the Skip permission prompts switch turned on](assets/sessions/engine-permissions.png)

To be asked instead, turn off **Settings → Engines → Skip permission prompts**, or set this in `state.json`:

```json
{ "engines.permissionBypass": false }
```

The change applies to sessions you start afterwards.

## What Rove adds to each engine

| Engine | Flag |
|---|---|
| `claude`, `antigravity`, `codebuddy` | `--dangerously-skip-permissions` |
| `codex` | `--dangerously-bypass-approvals-and-sandbox` |
| `cursor` | `--force` |
| `devin` | `--permission-mode dangerous` |
| `droid` | `--auto high` |
| `vibe` | `--auto-approve` |
| `crush`, `dcode`, `qodercli`, `qwen` | `--yolo` |

Other engines start without a flag. If your [launch command](ENGINES-PICKING.md#change-the-launch-command) already sets a permission flag, Rove adds nothing.

## When Claude Code still asks

In Chat, a few requests come up even with prompts off:

- **A command Claude Code could not read with certainty** runs.
- **An `rm` with an uncertain target**, such as `rm -rf "$DIR"/*`, goes back to Claude to rewrite.
- **You get a card** for an `rm` of your home folder, the working folder or one above it, the filesystem root, or a mounted drive. Your own `ask` rules, hooks, questions and plans also reach you.

`~/.rove/client.log` records every request and its reason under `claude-permission`.

## See also

- [Workspace trust](ENGINES-TRUST.md): the other question an engine asks
- [Custom engines](ENGINES-CUSTOM.md)
