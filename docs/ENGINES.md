# Engines

An **engine** is the AI coding CLI a session runs inside its hosted terminal: `claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, `omp`, a shipped contrib CLI, or any custom command you register.

![Built-in engines, catalog CLIs detected on PATH, and custom or plugin engines supported by Rove](assets/brand/promo-engines.png)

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

## In this section

- [Pick an engine](ENGINES-PICKING.md)
- [Activity badges](ENGINES-ACTIVITY.md)
- [Resume and fork conversations](ENGINES-RESUME.md)
- [Custom engines and protocols](ENGINES-CUSTOM.md)

## See also

- [Configuration](CONFIGURATION.md)
- [API reference](API.md)
- [Plugin authoring](PLUGIN-AUTHORING.md)
