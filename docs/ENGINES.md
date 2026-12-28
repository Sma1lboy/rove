# Engines

An **engine** is the coding agent a session runs, such as Claude Code, Codex or Antigravity. Rove starts the CLI you already have installed and signed in to.

![Built-in engines, catalog CLIs detected on PATH, and custom or mod engines supported by Rove](assets/sessions/engines.svg)

See which engines Rove found on this computer, and whether each is installed and signed in:

```bash
rove api engine-list --status --pretty
```

Start a session on one:

```bash
rove api add --repo "$PWD" --command codex --prompt "Fix the flaky login test"
```

In the TUI and the web client, choose the engine on the New session page. Claude Code is the default until you pick another.

## Which engines work

Any CLI that runs in a terminal can be an engine. These get more than a terminal:

| Engine | Id | What Rove adds |
|---|---|---|
| Claude Code | `claude` | Account, quota, history, model and effort pickers |
| Codex | `codex` | Account, quota, history, model and effort pickers |
| GitHub Copilot | `copilot` | Account, history |
| Kimi Code | `kimi` | Account, model picker |
| Pi, OMP | `pi`, `omp` | History, model and effort pickers |
| IBM Bob | `bob` | Sign-in check, history |

Antigravity, Cursor, OpenCode, Gemini CLI, Devin and 15 more appear as soon as their command is on your `PATH`. [Supported engines](ENGINES-CATALOG.md) lists all of them with what each can do.

Sessions show working, done and needs input for most engines ([Activity badges](ENGINES-ACTIVITY.md)).

OMP's own composer opens a large-paste menu at 100 pasted lines and takes the next Enter to choose an option instead of submitting. Messages of 100 or more lines sent to an OMP session are therefore saved under `~/.rove/attachments/` and the engine is handed a short reference to read; the transcript still shows the full message.

## In this section

- [Pick an engine](ENGINES-PICKING.md)
- [Model and reasoning effort](ENGINES-EFFORT.md)
- [Change a running session](ENGINES-CHANGE.md)
- [Permission prompts](ENGINES-PERMISSIONS.md)
- [Workspace trust](ENGINES-TRUST.md)
- [Supported engines](ENGINES-CATALOG.md)
- [Quota across accounts](ENGINES-QUOTA.md)
- [Token use and cost](ENGINES-USAGE.md)
- [Automatic handoff](ENGINES-HANDOFF.md): continue on another engine at a limit
- [Engine profiles](ENGINES-PROFILES.md): two accounts on one engine
- [Activity badges](ENGINES-ACTIVITY.md)
- [Resume and fork conversations](ENGINES-RESUME.md)
- [Custom engines and protocols](ENGINES-CUSTOM.md)
