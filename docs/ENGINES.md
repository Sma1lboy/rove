# Engines

An **engine** is the coding agent a session runs, such as Claude Code, Codex or Antigravity. Rove runs that agent's own CLI, signed in with your account. It does not include an agent or an account.

## If you have no agent yet

Start with Claude Code or Codex. You need an account with its maker: Anthropic for Claude Code, OpenAI for Codex.

**In Rove on the web or desktop:**

1. Open **Settings → Engines** and click **Install** beside the agent. If you do not see it there, open **Not installed**. The install opens on a page of its own that shows what the installer prints and then offers the sign-in (on a phone, the command to run on the computer); **‹ Engines** goes back while it runs, and Rove tells you when it is done. An agent that is installed but not signed in has **Sign in** on its row. New session's agent menu has the same installs behind **Install another agent**: pick one, and once it is installed New session has it chosen. Claude Code and Codex need no Node.js. With no session yet, the first page installs Claude Code with one click.
2. Go back to the first page and click **Sign in to Claude** (or the agent you installed).

**In a terminal** on macOS or Linux, run the maker's installer, then start the agent once and sign in:

```bash
curl -fsSL https://claude.ai/install.sh | bash      # Claude Code, then run: claude
curl -fsSL https://chatgpt.com/codex/install.sh | sh  # Codex, then run: codex
```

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
