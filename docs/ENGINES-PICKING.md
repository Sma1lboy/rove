# Pick an engine

Choose an engine on the New session page or press `v` on a sidebar row. New sessions default to your last-picked engine, then Settings → Engines (`defaultVendor`), then `claude`. From scripts, pass `rove api add --command <engine-or-command>`.

![The New session engine picker showing available CLIs alongside model and reasoning effort selectors](assets/sessions/tui-engine-picker.png)

Uninstalled engines and engines toggled off in Settings → Engines stay hidden in New session. Custom engines always appear.

Settings → Engines lists the engines installed on this machine. Your default engine and engines you added or gave a command are listed even when their program is missing. In the web and desktop apps, built-in engines that are not installed sit in a folded **Not installed** group under the list; **Install** opens a terminal that runs the engine's install command (for example `npm install -g @github/copilot`). The terminal UI leaves them out.

## Reasoning effort

| Engine | Levels | Flag |
|---|---|---|
| `claude` | `low`, `medium`, `high`, `xhigh`, `max` | `--effort <level>` |
| `codex` | `low`, `medium`, `high`, `xhigh`, `max`, `ultra`, `persistent` | `-c model_reasoning_effort=<level>` |
| `pi`, `omp` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (`omp` adds `persistent` and `auto`) | `--thinking <level>` |
| `antigravity` | `none`, `low`, `medium`, `high`, `xhigh`, `max` | `--effort <level>` |
| `qodercli` | `low`, `medium`, `high`, `xhigh`, `max` | `--reasoning-effort <level>` |
| `codebuddy` | `minimal`, `low`, `medium`, `high`, `xhigh`, `max` | `--effort <level>` |
| `vibe` | `off`, `low`, `medium`, `high`, `xhigh`, `max` | `--thinking <level>` |

For Antigravity, model ids with a tier suffix (such as `gemini-4-neon-high`) override `--effort`. Pin the bare id (such as `gemini-4-neon`) to control tier with effort.

Cursor Agent has no effort flag. Some of its models take one inside the model name: `--model 'claude-opus-4-8[effort=high]'`.

Set effort in these places:

- `rove api add --effort LEVEL` (reaches the first turn)
- Sidebar row menu → **Change engine** (`←`/`→`, clear with **engine default**)
- `rove api update --task-id ID --effort LEVEL`
- `rove api tab-new --kind engine --effort LEVEL` and `rove api send --replace --effort LEVEL`, for one conversation
- `rove bot set ID --effort LEVEL`, for a Claude or Codex [bot](BOTS.md)

A new conversation in the same worktree starts on its parent's model and effort. On another engine it takes the nearest level that engine has, and that engine's default model. An engine with no levels starts without one. A different command that writes its own model or effort (`codex -m gpt-x`, or a preset with `--effort high`) takes neither from the parent; a command of the same engine that writes neither takes both. Pick **default**, or pass `--model ""` or `--effort ""`, to start on the engine's own default instead.

When several engines run the same prompt (`rove api add --agents claude:1,codex:1`), `--effort` works the same way: each engine takes its nearest level. Set them apart with `--agent-models claude=opus,codex=gpt-6.3-astra` and `--agent-efforts claude=high,codex=ultra`.

## Model

Models pass verbatim in each engine's spelling (Claude alias or id, Codex slug, Pi/OMP pattern or `provider/id`). Run `rove api engine-list` to see suggested models per engine.

Set a model with `rove api add --model MODEL`, **Change engine** / New session, or `rove api update --task-id ID --model MODEL`. Engines with no model flag reject `--model` up front (`BAD_MODEL`). Name the engine too (`--command claude --model opus`): when you leave it out and the model belongs to another engine than the default one, `add` is refused with `BAD_MODEL` instead of starting the wrong engine. With the engine named, a model of another vendor only gets a warning, because your command may go through a gateway that serves it. Switching a session to a different engine clears its pinned model and effort.

Every TUI screen that picks an engine remembers the model and effort you last started it with and opens on them, also when you switch engines there. Fork and Continue open on the current conversation's own. Clear the model and pick no effort to go back to the engine defaults.

## Change a running session

On the web, click the engine button in the message box, or right-click the session and choose **Change engine**. Pick a model and an effort. The engine restarts and reopens the same conversation.

In the TUI, right-click the session and choose **Change engine**. Picking another engine there applies when the session next opens.

If the engine is answering, choose when:

| Button | What happens |
|---|---|
| **Restart after this answer** | Waits as the first message in the queue. Remove it there to cancel |
| **Restart now** | Asks first, then stops the answer where it is |

Queued messages go out after the engine is back. The restart also waits for commands the session is still running and, on engines whose input box Rove can read, for text you typed in the terminal but have not sent. On the others the menu says that text is lost.

Picking another engine starts a new conversation with a handoff you can edit, because one engine cannot open another's conversation. Bots switch [in place](BOTS-ENGINES.md#switch-engine-model-or-reset-chat).

From a shell, use [`rove api tab-engine`](API-DRIVE.md).

## Workspace trust

Before launching into a Rove-created worktree, Rove pre-trusts that directory in the engine's trust file so unattended sessions do not stall on first-run dialogs. Your own directories are never modified.

| Engine | Trust store | Env override |
|---|---|---|
| `claude` | `~/.claude.json` | `CLAUDE_CONFIG_DIR` |
| `codex` | `~/.codex/config.toml` | `CODEX_HOME` |
| `bob` | `~/.bob/trustedFolders.json` | — |
| `copilot` | `~/.copilot/config.json` | `COPILOT_HOME` |
| `kimi` | `~/.kimi-code/workspace-trust/` | `KIMI_CODE_HOME` |
| `pi` | `~/.pi/agent/trust.json` | `PI_CODING_AGENT_DIR` |
| `antigravity` | `~/.gemini/antigravity-cli/settings.json` | — |
| `omp`, `opencode` | None required | — |

Other contrib, mod, and custom engines (including Cursor Agent) may show their own interactive trust prompt once in the terminal.

Rove leaves a Claude config alone when it is a symbolic link, read-only, unreadable or not valid JSON. Claude then asks.

### Claude commands that switch accounts

A shell function or script such as `claudecpa` can set `CLAUDE_CONFIG_DIR` itself, just before it runs `claude`. For these commands Rove waits until the wrapper starts `claude`, then writes the trust into the account that `claude` is about to use. Your default account's file is not touched.

Rove does this only for worktrees it created, never for a parent folder, the main checkout, a worktree you adopted, or a folder the wrapper moves to.

Claude asks its own trust question when Rove cannot tell which account is in use:

- the wrapper runs Claude by a full path, through `npx`, or in a way that resets `PATH`
- the wrapper does not pass Rove's arguments (`"$@"`) on to `claude`
- you are on Windows

The session then shows as waiting for you: `rove api get-task` reports `permission_needed`, and the Inbox lists it.

For the other engines in the table, Rove writes to the account in its own environment, so a wrapper or an [engine profile](ENGINES-PROFILES.md) with its own config folder may still ask once per worktree.

## Engine update prompts

Rove launches Codex with `-c check_for_update_on_startup=false` so startup update menus do not eat the first prompt; update Codex with its installer (`npm i -g @openai/codex` or `brew upgrade codex`). Check installed engine versions in Settings → Engines, `rove doctor`, or `rove api engine-list --status`.

## Permission prompts

**By default, Rove starts supported engines with their skip-permission-prompts flag so hosted sessions can run unattended.** Turn this off in Settings → Engines (**Skip permission prompts**) or set `"engines.permissionBypass": false` in `state.json`. Changes apply to sessions launched afterwards.

| Engine | Default bypass flag |
|---|---|
| `claude` | `--dangerously-skip-permissions` |
| `codex` | `--dangerously-bypass-approvals-and-sandbox` |
| `antigravity` | `--dangerously-skip-permissions` |
| `cursor` | `--force` |
| `droid` | `--auto high` |
| `devin` | `--permission-mode dangerous` |
| `qodercli` | `--yolo` |
| `qwen` | `--yolo` |
| `codebuddy` | `--dangerously-skip-permissions` |
| `vibe` | `--auto-approve` |
| `crush` | `--yolo` |
| `dcode` | `--yolo` |

In Chat, Claude Code still raises a few requests in this mode, and Rove handles them by reason:

- A command Claude Code only could not read with certainty runs.
- An `rm` whose target is uncertain, such as `rm -rf "$DIR"/*`, goes back to Claude to rewrite. Nobody is asked.
- You still get a card for an `rm` of the filesystem root, your home folder, the working folder or a folder above it, or a mounted drive; for your own `ask` rules and hooks; and for questions and plans.

Every request and its reason is recorded in `~/.rove/client.log` under `claude-permission`.

If your custom launch command already specifies a permission flag (`--permission-mode`, `--yolo`, `--full-auto`, `-a`, `-s`, `-f`), Rove adds nothing. Mod engines can opt in via `permission_bypass_flag`.

## Custom launch commands

Override any engine's command in Settings → Engines or `state.json`:

```json
{ "engineCommand.claude": "claude --model opus" }
```

Commands run inside your login shell, so shell aliases and functions work. Quotes are preserved. A shell alias that already supplies a permission flag counts the same way: Rove does not repeat its own flag, and the alias's other arguments still apply. On macOS and Linux (zsh, bash, sh, dash, ksh), `ctrl+z` suspends the engine and `fg` resumes it.

- **Clean exit (`0`, e.g. `/exit`):** drops to a shell in the same folder with no error badge or Inbox alert. Press `F5` in the TUI to relaunch.
- **Crash or non-zero exit:** shows a failure banner with **Retry**, **Settings → Engines**, and **Continue in another engine**.
