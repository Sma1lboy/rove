# Engines

An **engine** is the AI coding CLI a session runs inside its hosted terminal: `claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, `omp`, a shipped contrib CLI, or any custom command you register.

Each session has its own worktree and branch. Additional tabs in the same session share that directory, so start a separate session when you need git isolation.

## Supported engines

| Engine | Id | Account | Activity | History | Effort levels | Model flag |
|---|---|---|---|---|---|---|
| Claude Code | `claude` | Yes | Hooks | Yes | `low`–`max` | `--model` |
| Codex | `codex` | Yes | Hooks (after trust) | Yes | `none`–`max` | `--model` |
| GitHub Copilot | `copilot` | Yes | Screen | Yes | — | — |
| Kimi Code | `kimi` | Yes | Hooks | Handoff only | — | `--model` |
| Pi | `pi` | — | Hooks + screen | Yes | `off`–`max` | `--model` |
| OMP | `omp` | — | Hooks | Yes | `off`–`max` | `--model=` |
| IBM Bob | `bob` | Signed in/out | Screen | Yes | — | — |
| Cursor Agent | `cursor` | Binary only | Screen + hook | — | — | `--model` |
| Antigravity | `antigravity` | Binary only | Screen | — | `low`–`max` | `--model` |
| OpenCode | `opencode` | Binary only | Screen + plugin | — | — | `--model` |
| Gemini CLI | `gemini` | Binary only | Screen | — | — | `--model` |
| Droid, Devin, Qoder, Grok, Hermes | contrib | Binary only | Screen + hook | — | — | — |
| Kilo | `kilo` | Binary only | Screen + plugin | — | — | — |
| MastraCode | `mastracode` | Binary only | Hooks | — | — | — |
| Amp, Cline, Kiro, Maki | contrib | Binary only | Screen | — | — | — |
| Any ACP CLI | `acp` | Binary only | OSC 7501 | Yes | — | — |
| Custom | custom | Binary only | — | — | — | — |

- **Claude Code** is the default engine and powers quota tracking, rate-limit auto-resume, and the Settings usage panel. **Codex** also reports quota from its local rollout logs.
- **Contrib engines** (`gemini`, `opencode`, `cursor`, `grok`, `droid`, `amp`, `devin`, `qodercli`, `cline`, `kiro`, `maki`, `antigravity`, `hermes`, `kilo`, `mastracode`) appear automatically when their binary is on `PATH`. They provide launch commands and activity badges without account detection or history.
- **IBM Bob** launches as `bob chat --trust` with pasted first messages. Restarting a Bob tab starts a new conversation rather than resuming.
- **GitHub Copilot** and **Antigravity** receive their first prompt via `-i <prompt>`. **OpenCode** and **Kilo** paste the first prompt after launch (waiting up to 20 s for startup dialogs to clear).
- **Kimi** supports activity badges and cross-engine handoff, but `rove api read-output` returns `engine_unsupported`.
- **Plugins** can also register engines via `[[engines]]` in their manifest ([Plugin authoring](PLUGIN-AUTHORING.md)).

**Session titles:** a session starts named after your first message. Later renames (`rove api update --title`, UI rename, or a changed terminal title from the engine) take precedence.

## Picking an engine

Choose an engine on the New session page or press `v` on a sidebar row. New sessions default to your last-picked engine, then Settings → Engines (`defaultVendor`), then `claude`. From scripts, pass `rove api add --command <engine-or-command>`.

Uninstalled engines and engines toggled off in Settings → Engines stay hidden in New session. Custom engines always appear.

### Reasoning effort

| Engine | Levels | Flag |
|---|---|---|
| `claude` | `low`, `medium`, `high`, `xhigh`, `max` | `--effort <level>` |
| `codex` | `none`, `low`, `medium`, `high`, `xhigh`, `max` | `-c model_reasoning_effort=<level>` |
| `pi`, `omp` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` | `--thinking <level>` |
| `antigravity` | `low`, `medium`, `high`, `xhigh`, `max` | `--effort <level>` |

For Antigravity, model ids with a tier suffix (such as `gemini-4-neon-high`) override `--effort`. Pin the bare id (such as `gemini-4-neon`) to control tier with effort.

Set effort in three places:

- `rove api add --effort LEVEL` (reaches the first turn)
- Sidebar row menu → **Change engine** (`←`/`→`, clear with **engine default**)
- `rove api update --task-id ID --effort LEVEL`

Engines without effort support ignore this setting.

### Model

Models pass verbatim in each engine's spelling (Claude alias or id, Codex slug, Pi/OMP pattern or `provider/id`). Run `rove api engine-list` to see suggested models per engine.

Set a model with `rove api add --model MODEL`, **Change engine** / New session, or `rove api update --task-id ID --model MODEL`. Engines with no model flag reject `--model` up front (`BAD_MODEL`). Switching a session to a different engine clears its pinned model and effort.

### Auto routing

Start a session by depth (`swift`, `standard`, `deep`) instead of picking engine, model, and effort manually. Configure tiers in Settings → **Auto routing** (`autoRouting.<tier>.*` in [Configuration](CONFIGURATION.md)). Invalid or logged-out tiers fail early with `TIER_UNAVAILABLE`.

Pass `--tier auto` to classify depth from your prompt (off until configured in Settings).

### Workspace trust

Before launching into a Rove-created worktree, Rove pre-trusts that directory in the engine's trust file so unattended sessions do not stall on first-run dialogs. Your own directories are never modified.

| Engine | Trust store | Env override |
|---|---|---|
| `claude` | `~/.claude.json` | `CLAUDE_CONFIG_DIR` |
| `codex` | `~/.codex/config.toml` | `CODEX_HOME` |
| `bob` | `~/.bob/trustedFolders.json` | — |
| `copilot` | `~/.copilot/config.json` | — |
| `kimi` | `~/.kimi-code/workspace-trust/` | `KIMI_CODE_HOME` |
| `pi` | `~/.pi/agent/trust.json` | `PI_CODING_AGENT_DIR` |
| `antigravity` | `~/.gemini/antigravity-cli/settings.json` | — |
| `omp`, `opencode` | None required | — |

Other contrib, plugin, and custom engines (including Cursor Agent) may show their own interactive trust prompt once in the terminal.

### Engine update prompts

Rove launches Codex with `-c check_for_update_on_startup=false` so startup update menus do not eat the first prompt; update Codex with its installer (`npm i -g @openai/codex` or `brew upgrade codex`). Check installed engine versions in Settings → Engines, `rove doctor`, or `rove api engine-list --status`.

### Permission prompts

**By default, Rove starts supported engines with their skip-permission-prompts flag so hosted sessions can run unattended.** Turn this off in Settings → Engines (**Skip permission prompts**) or set `"engines.permissionBypass": false` in `state.json`. Changes apply to sessions launched afterwards.

| Engine | Default bypass flag |
|---|---|
| `claude` | `--dangerously-skip-permissions` |
| `codex` | `--dangerously-bypass-approvals-and-sandbox` |
| `antigravity` | `--dangerously-skip-permissions` |
| `cursor` | `--force` |

If your custom launch command already specifies a permission flag (`--permission-mode`, `--yolo`, `--full-auto`, `-a`, `-s`, `-f`), Rove adds nothing. Plugin engines can opt in via `permission_bypass_flag`.

### Custom launch commands

Override any engine's command in Settings → Engines or `state.json`:

```json
{ "engineCommand.claude": "claude --model opus" }
```

Commands run inside your login shell, so shell aliases and functions work. Quotes are preserved. On macOS and Linux (zsh, bash, sh, dash, ksh), `ctrl+z` suspends the engine and `fg` resumes it.

- **Clean exit (`0`, e.g. `/exit`):** drops to a shell in the same folder with no error badge or Inbox alert. Press `F5` in the TUI to relaunch.
- **Crash or non-zero exit:** shows a failure banner with **Retry**, **Settings → Engines**, and **Continue in another engine**.

## Activity badges

Sidebar badges show **working**, **done**, or **needs input** automatically using engine hooks, OSC 7501 terminal reports, or screen rules:

- **Full badges (hooks):** `claude`, `kimi`, `omp`, `opencode`, `kilo`, `mastracode`.
- **Codex:** reports working and done once you approve Rove's hooks in Codex via `/hooks`. Codex has no needs-input hook.
- **Screen-based engines:** `copilot`, `bob`, `pi` (for modals), and most contrib engines rely on screen rules while a TUI tab is attached (within 6 s).
- **Hermes:** requires enabling `rove-agent-state` in `~/.hermes/config.yaml` if Rove cannot edit it automatically (`rove doctor` reports this).
- **OSC 7501:** any CLI can emit `ESC ] 7501 ; state=working|blocked|done|idle|error|clear ST` to update badges even without an attached TUI.

Check hook and agent-skill status in Settings → Engines or `rove doctor`. Install or refresh the bundled Rove skill for every installed engine with `rove skill install`.

## Resuming and forking

**Resume:** restarting a tab reopens the same conversation on `claude`, `codex`, `kimi`, `pi`, `omp`, and `acp` engines. `copilot`, `bob`, and generic custom engines launch fresh. Tabs that never sent a message start fresh.

**Continue in a new tab:** press `ctrl+a` `c` (TUI) or choose **Continue in another engine…** from the tab or session menu (web/desktop) to branch in the same worktree.

- **Same engine (native fork):**

| Engine | Native fork | Behavior |
|---|---|---|
| `claude` | Yes | `--resume <src> --fork-session` |
| `codex` | Yes | `codex fork <src>` |
| `pi` | Yes | `--fork <src>` |
| `omp`, `copilot`, `kimi` | No | Fresh session with transcript handoff |
| Custom | Depends | Forks if using a built-in protocol; else refused |

- **Different engine (handoff):** starts a fresh session on the new engine and passes the old transcript path (or recent turns for Bob, or terminal tail in web/desktop for custom engines) so it can pick up where the last engine stopped. Useful when hitting a rate limit mid-task.

## Custom engines

Register any CLI under Settings → Engines → **+ Add engine**, or in `state.json`:

```json
{
  "customEngineIds": ["aider"],
  "engineCommand.aider": "aider --model sonnet",
  "engineName.aider": "Aider",
  "engineProtocol.aider": "claude"
}
```

- Set `engineProtocol.<id>` to a built-in id (for wrappers or shims) to reuse its transcript reader, trust pre-answer, and delivery rules.
- Set `"engineProtocol.<id>": "acp"` for any CLI speaking Agent Client Protocol (JSON-RPC 2.0 over stdio). Rove bridges it automatically with resume, OSC 7501 activity, and transcripts under `~/.rove/acp-sessions/`.
- Omit `engineProtocol.<id>` to run with the **generic** protocol (paste delivery, no history or trust pre-answer).
- Press `x` on an engine row in Settings to reset overrides or remove a custom engine.

## Engine presets and protocols

Rove separates **command** (what runs, such as `claude` or `codex --search`) from **protocol** (which adapter handles history, trust, and delivery).

Protocol resolution order:

1. If the command's first token matches a built-in, contrib, plugin, or custom preset, use that preset's protocol.
2. Otherwise, check wrappers (such as `env FOO=1 claude` or `node …/codex.js`) for a known engine binary.
3. Otherwise start as **generic**. If a running generic tab later spawns a recognized built-in engine, Rove upgrades its protocol in place (and saves `engineProtocol.<id>` for custom presets).

Run `rove api engine-list` to inspect every preset's raw command and resolved protocol.

## Where conversations are stored

Engines own their transcripts; Rove only reads them, so history survives crashes, `rove reset`, and reboots.

| Engine | Transcript location |
|---|---|
| `claude` | `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl` |
| `codex` | `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-*.jsonl` |
| `copilot` | `~/.copilot/session-state/<id>/events.jsonl` |
| `kimi` | `~/.kimi-code/session_index.jsonl` → `wire.jsonl` |
| `bob` | `~/.bob/db/bob.db` (SQLite) |
| `pi`, `omp` | `<agent-dir>/sessions/<encoded-cwd>/*.jsonl` |
| `acp` | `~/.rove/acp-sessions/<encoded-cwd>/<sessionId>.jsonl` |

## See also

- [Configuration](CONFIGURATION.md)
- [API reference](API.md)
- [Plugin authoring](PLUGIN-AUTHORING.md)
