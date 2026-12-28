# Model and reasoning effort

Pick a model and how hard it thinks, for one session or one conversation. Leave both alone and the engine uses its own defaults.

![Effort levels of Codex, Claude and Antigravity side by side: ultra on Codex becomes max on Claude, high stays high](assets/sessions/engine-effort.svg)

```bash
rove api add --command claude --model opus --effort high --prompt "Redesign the cache"
```

On the web and in the TUI, both are next to the engine on the New session page. Each engine opens on what you last started it with.

## Effort levels

| Engine | Levels |
|---|---|
| `claude`, `qodercli` | `low`, `medium`, `high`, `xhigh`, `max` |
| `codex` | The same, plus `ultra`, `persistent` |
| `antigravity` | `none`, `low`, `medium`, `high`, `xhigh`, `max` |
| `vibe` | `off`, `low`, `medium`, `high`, `xhigh`, `max` |
| `codebuddy` | `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |
| `pi` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |
| `omp` | The same as `pi`, plus `persistent`, `auto` |

- **Antigravity:** a model id that ends in a level, such as `gemini-4-neon-high`, wins over the effort. Pick the bare id to choose the effort yourself.
- **Cursor Agent** takes the effort inside the model name: `--model 'claude-opus-4-8[effort=high]'`.

## Models

`rove api engine-list` lists suggested models for each engine. Write the name the way that engine spells it. An engine without a model option refuses `--model` with `BAD_MODEL`.

**Name the engine too.** `--model opus` without `--command claude` is refused when your default engine is another one.

## Where to set them

| For | Command |
|---|---|
| A new session | `rove api add --model M --effort L` |
| A session you have | `rove api update --task-id ID --model M --effort L` |
| One new conversation | `rove api tab-new --kind engine --model M --effort L` |
| A running conversation | [`rove api tab-engine`](ENGINES-CHANGE.md) |
| A [bot](BOTS.md) | `rove bot set ID --model M --effort L` |
| Several engines at once | `--agent-models claude=opus,codex=gpt-6.3-astra` and `--agent-efforts claude=high,codex=ultra` |

## What a new conversation starts with

A new conversation in the same worktree takes the model and effort of the one it came from. On another engine it takes the nearest effort level and that engine's own model. A launch command that sets its own model or effort keeps them.

To go back to the engine's defaults, pick **default**, or pass `--model ""` or `--effort ""`.

## See also

- [Change a running session](ENGINES-CHANGE.md)
- [Pick an engine](ENGINES-PICKING.md)
