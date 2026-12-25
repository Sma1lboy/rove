# Supported engines

Every engine Rove knows, and what it can do with each. Rove uses the CLI on your `PATH`; it does not install engines unless you click **Install** in **Settings → Engines**.

| Engine | Id | Account | Activity | History | Effort levels | Model |
|---|---|---|---|---|---|---|
| Claude Code | `claude` | Yes | Hooks | Yes | `low`–`max` | Yes |
| Codex | `codex` | Yes | Hooks (after trust) | Yes | `low`–`persistent` | Yes |
| GitHub Copilot | `copilot` | Yes | Screen | Yes | — | — |
| Kimi Code | `kimi` | Yes | Hooks | Handoff only | — | Yes |
| Pi | `pi` | — | Hooks + screen | Yes | `off`–`max` | Yes |
| OMP | `omp` | — | Hooks | Yes | `off`–`max`, `auto` | Yes |
| IBM Bob | `bob` | Signed in/out | Screen | Yes | — | — |
| Cursor Agent | `cursor` | Binary only | Screen + hook | — | — | Yes |
| Antigravity | `antigravity` | Binary only | Screen | Yes | `low`–`max` | Yes |
| OpenCode | `opencode` | Binary only | Screen + plugin | — | — | Yes |
| Gemini CLI | `gemini` | Binary only | Hooks + screen | — | — | Yes |
| Qoder CLI | `qodercli` | Binary only | Hooks + screen | — | `low`–`max` | Yes |
| Qwen Code | `qwen` | Binary only | Hooks + screen | — | — | Yes |
| CodeBuddy Code | `codebuddy` | Binary only | Hooks + screen | — | `minimal`–`max` | Yes |
| Mistral Vibe | `vibe` | Binary only | Hooks + screen | — | `off`–`max` | Yes |
| Deep Agents Code | `dcode` | Binary only | Hooks + screen | — | — | Yes |
| Droid | `droid` | Binary only | Hooks + screen | — | — | — |
| Devin | `devin` | Binary only | Hooks + screen | — | — | Yes |
| Grok, Hermes | contrib | Binary only | Screen + hook | — | — | — |
| Kilo | `kilo` | Binary only | Screen + plugin | — | — | — |
| MastraCode | `mastracode` | Binary only | Hooks | — | — | — |
| Crush | `crush` | Binary only | Hooks + screen | — | — | — |
| Amp | `amp` | Binary only | Screen + plugin | — | — | — |
| Cline, Kiro, Maki | contrib | Binary only | Screen | — | — | — |
| Any ACP CLI | `acp` | Binary only | OSC 7501 | Yes | — | — |
| Custom | custom | Binary only | — | — | — | — |

- **Account:** Rove shows who is signed in. "Binary only" means it checks only that the CLI is installed.
- **Activity:** where the working, done and needs input badge comes from ([Activity badges](ENGINES-ACTIVITY.md)).
- **Model:** you can pick one when you start a session.
- **History:** Rove can read the conversation for Chat, search and `read-output`. Kimi's can only be handed to another engine.

## Notes per engine

**Claude Code.** To stop Rove from checking your Claude quota, run `rove config` and set `"usage.claudeQuota": false`. Sessions still work, but the quota bar disappears and Rove no longer resumes a session by itself when the limit resets.

**Codex.** The model menu lists Codex's own models first, then the ones from your gateway config. Leave the model empty to use your Codex default. The `persistent` effort keeps one turn working for hours.

**Droid.** The interactive CLI has no model or effort flag. Use `/model` inside the session.

**IBM Bob.** Restarting a Bob tab starts a new conversation instead of resuming the old one.

**Gemini CLI, Devin, Droid.** Rove adds its hooks to the CLI's own settings file: `~/.gemini/settings.json`, `~/.config/devin/config.json` or `~/.factory/settings.json`.

## Images in the first message

Claude Code, Codex and Antigravity receive images from the New session page directly. Other engines get a reference to the file. If a startup dialog blocks the CLI, look at its terminal before you retry.

## Engines from elsewhere

- Any command you add yourself ([Custom engines](ENGINES-CUSTOM.md))
- Any CLI that speaks the Agent Client Protocol, as `acp`
- Engines a mod adds with `[[engines]]` ([Mod authoring](MOD-AUTHORING.md))
