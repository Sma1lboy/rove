# Engines

An **engine** is the AI coding CLI a session runs inside its hosted terminal: `claude`, `codex`, `bob`, `copilot`, `kimi`, `pi`, `omp`, a shipped contrib CLI, or any custom command you register.

![Built-in engines, catalog CLIs detected on PATH, and custom or mod engines supported by Rove](assets/sessions/engines.svg)

Each session has its own worktree and branch. Additional tabs in the same session share that directory, so start a separate session when you need git isolation.

## Supported engines

| Engine | Id | Account | Activity | History | Effort levels | Model flag |
|---|---|---|---|---|---|---|
| Claude Code | `claude` | Yes | Hooks | Yes | `low`–`max` | `--model` |
| Codex | `codex` | Yes | Hooks (after trust) | Yes | `low`–`persistent` | `--model` |
| GitHub Copilot | `copilot` | Yes | Screen | Yes | — | — |
| Kimi Code | `kimi` | Yes | Hooks | Handoff only | — | `--model` |
| Pi | `pi` | — | Hooks + screen | Yes | `off`–`max` | `--model` |
| OMP | `omp` | — | Hooks | Yes | `off`–`max`, `auto` | `--model=` |
| IBM Bob | `bob` | Signed in/out | Screen | Yes | — | — |
| Cursor Agent | `cursor` | Binary only | Screen + hook | — | — | `--model` |
| Antigravity | `antigravity` | Binary only | Screen | — | `low`–`max` | `--model` |
| OpenCode | `opencode` | Binary only | Screen + plugin | — | — | `--model` |
| Gemini CLI | `gemini` | Binary only | Hooks + screen | — | — | `--model` |
| Qoder CLI | `qodercli` | Binary only | Hooks + screen | — | `low`–`max` | `--model` |
| Qwen Code | `qwen` | Binary only | Hooks + screen | — | — | `--model` |
| CodeBuddy Code | `codebuddy` | Binary only | Hooks + screen | — | `minimal`–`max` | `--model` |
| Mistral Vibe | `vibe` | Binary only | Hooks + screen | — | `off`–`max` | `--model` |
| Deep Agents Code | `dcode` | Binary only | Hooks + screen | — | — | `--model` |
| Droid | `droid` | Binary only | Hooks + screen | — | — | — |
| Devin | `devin` | Binary only | Hooks + screen | — | — | `--model` |
| Grok, Hermes | contrib | Binary only | Screen + hook | — | — | — |
| Kilo | `kilo` | Binary only | Screen + plugin | — | — | — |
| MastraCode | `mastracode` | Binary only | Hooks | — | — | — |
| Crush | `crush` | Binary only | Hooks + screen | — | — | — |
| Amp | `amp` | Binary only | Screen + plugin | — | — | — |
| Cline, Kiro, Maki | contrib | Binary only | Screen | — | — | — |
| Any ACP CLI | `acp` | Binary only | OSC 7501 | Yes | — | — |
| Custom | custom | Binary only | — | — | — | — |

- **Claude Code** is the default engine. To leave subscription credentials to the CLI, run `rove config` and set `"usage.claudeQuota": false` in the top-level JSON object. This stops background and rate-limit probes for the default account and every Claude profile. The quota probe skips the keychain, credential files and `/api/oauth/usage`. Claude sessions still work, but Claude quota disappears on the next refresh and automatic quota resumes are skipped. Set the key to `true` (the default) to restore checks.
- **Codex** reports quota from its local rollout logs. The model picker reads `codex debug models` (cached 15 minutes): Codex's own models first, then any gateway entries from your local config grouped by prefix; if the command fails it shows a built-in list. Effort runs from `low` to `ultra`, plus `persistent`, which keeps one turn working for hours. A Codex session stays working while a tool call in its rollout has no output yet, so a command that runs for hours without writing anything still counts as the same turn. Leave the model unset to use your local Codex default, including when comparing engines in the web app.
- **Contrib engines** (`antigravity`, `opencode`, `cursor`, `grok`, `droid`, `amp`, `devin`, `qodercli`, `cline`, `kiro`, `maki`, `gemini`, `hermes`, `kilo`, `mastracode`, `qwen`, `codebuddy`, `vibe`, `crush`, `dcode`) appear automatically when their binary is on `PATH`. They provide launch commands and activity badges without account detection or history.
- **Gemini CLI** gets its hooks in `~/.gemini/settings.json` (under `GEMINI_CLI_HOME` when set). A multi-repo session passes each extra worktree as `--include-directories`.
- **Devin** gets its hooks in `~/.config/devin/config.json` (under `XDG_CONFIG_HOME` when set): prompt, permission request and stop drive the badge. The model picker reads `devin models list --format json` (cached 15 minutes) and falls back to the `opus`, `sonnet`, `swe`, `codex` and `gemini` aliases. The first message goes after `--`, resume uses `--resume <id>`, and skipping permission prompts launches with `--permission-mode dangerous` unless the command already sets a mode.
- **Droid** gets its hooks in `~/.factory/settings.json`; a `~/.factory/hooks.json` entry for the same event replaces Rove's. Skipping permission prompts launches it with `--auto high`. Interactive `droid` has no model or reasoning-effort flag (only `droid exec` does), so Rove doesn't offer them; use `/model` inside the session.
- **IBM Bob** launches as `bob chat --trust`, with the first message passed after `--` on the command line. Restarting a Bob tab starts a new conversation rather than resuming.
- **Images in a new local session** go directly into the first message for Claude Code, Codex and Antigravity. Codex receives one `--image` per attachment. Claude Code and Antigravity receive each image through terminal paste. Rove waits for the attachment count before sending the message. If a startup dialog blocks input or the CLI does not confirm an image, check the terminal before retrying. PDFs, other files and engines without image support keep file references. Engine adapters opt in through `EngineCapabilities.firstPromptImages` with an argument builder or a terminal readiness check (zero for the empty composer, then the number attached).
- **GitHub Copilot**, **Antigravity** (text only), **Qoder CLI** and **Qwen Code** receive their first prompt via `-i <prompt>`; **Deep Agents Code** via `-m <prompt>`, which stays interactive. **OpenCode**, **Kilo** and **Crush** paste the first prompt after launch (waiting up to 20 s for startup dialogs to clear).
- **Kimi** supports activity badges and cross-engine handoff, but `rove api read-output` returns `engine_unsupported`.
- **Mods** can also register engines via `[[engines]]` in their manifest ([Mod authoring](MOD-AUTHORING.md)).

![Built-in CLIs, contrib and mod engines, headless SDK and ACP engines, and auto-routing tiers all pass through the unified Engine Adapter contract for auth, models, trust, hooks, and history before launching in the Hosted PTY](assets/sessions/engines-routing.svg)

**Session titles:** a session starts named after your first message. Later renames (`rove api update --title`, UI rename, or a changed terminal title from the engine) take precedence.

## Engine profiles

Define named profiles under `engineProfiles` in `~/.config/rove/state.json` to switch accounts or environment overrides on the same engine without wrapper scripts:

```json
{
  "engineProfiles": {
    "work": {
      "vendor": "claude",
      "description": "Work account",
      "env": {
        "ANTHROPIC_BASE_URL": "https://proxy.corp.example"
      },
      "settings": {
        "model": "opus"
      }
    },
    "codex-team": {
      "vendor": "codex",
      "env": {
        "OPENAI_ORG_ID": "org-123"
      }
    }
  }
}
```

You can also add and remove profiles without editing the file: in the terminal UI, **Settings → Engines**, move to an engine and press `p`; in the browser, **Settings → Engines → the engine → Profiles**. Both write only the name and the engine; `env`, `settings` and the other fields stay hand-edited. Removing a profile drops its entry from `state.json`; its directory and sign-in stay on disk. A session uses a profile when it is started with `--profile <name>`; the new-session dialog does not offer one.

Pass `--profile <name>` when creating a session, and inspect configured profiles per engine with `engine-list`:

```bash
rove api engine-list --pretty
rove api add --repo "$PWD" --command claude --profile work --prompt "audit auth flow"
```

Before launching, Rove idempotently materializes `<ROVE_HOME>/.rove/profiles/<vendor>/<name>/`:

- **Isolated config directory:** exports the engine's declared config-directory variable (such as `CLAUDE_CONFIG_DIR` for `claude` or `CODEX_HOME` for `codex`) alongside any `env` entries declared on the profile. Account login state stays isolated inside that profile directory.
- **Shared capabilities:** symlinks declared subdirectories from the engine's default config directory (for example `skills/` and `plugins/` for `claude`, or `skills/` for `codex`) when the source exists and the profile has not created its own copy.
- **Non-destructive JSON settings merge:** shallow-merges declared JSON files (such as `settings.json` for `claude` or `hooks.json` for `codex`) from the default config directory into the profile directory via atomic temp-file rename. Profile-local keys and `engineProfiles.<name>.settings` overrides win; account credential files are never copied or overwritten.

The chosen profile is persisted on the task metadata (`.task.profile`) and reused across session restarts and `tab-revive`. Unknown profiles fail with `PROFILE_NOT_FOUND`; passing a profile configured for another engine fails with `PROFILE_VENDOR_MISMATCH`.

## Bots on Magpie

Turn on the **Magpie** first-party mod (**Mods** in the web app, or `rove mod install magpie`), then pick **Magpie** in a bot's Engine menu and one of its models. The list is Magpie's own catalog (`provider/model` ids and routing groups), searchable, read each time the menu opens. Claude Code stays the harness: tools, permissions, "ask before it acts", transcript and resume work as on Claude.

- Requests go only to the Magpie gateway on `127.0.0.1`, found from `gateway.json` and checked with `/api/hello`, named `magpie-rove`. Rove reads no Magpie key, account or setting, and the bot's Claude Code process gets no Anthropic key, OAuth token, custom header or other endpoint, including the bot endpoint setting and `~/.claude/settings.json`. Claude Code's background calls use the picked model too.
- Switching between Claude and Magpie is an engine switch like any other: the chat continues with a handoff, and going back resumes that engine's own session. A Claude session is never resumed on Magpie or the reverse. Changing the Magpie model keeps the conversation and asks no confirmation; picking Magpie from another engine asks first and names the model ([Switch engine](BOTS-ENGINES.md#switch-engine-model-or-reset-chat)).
- Magpie not running, the mod off, or the model gone from the catalog: Magpie stays in the menu marked unavailable, and a turn ends with the reason. Nothing falls back to Claude or another model; the next message checks again.
- Only bots that pick Magpie change. Sessions, New session, other engines and engine profiles are untouched. An engine you added yourself named `rove.magpie` keeps that id.

## Quota across accounts

The sidebar footer shows one quota slot: the engine of the selected session (the first engine with a reading when none is selected), with its tightest window and reset time. Click it for every account Rove can read for every engine:

- the engine's own sign-in,
- each profile's sign-in (read from the profile's config directory),
- the accounts in a local Magpie pool, when Magpie is running on this machine.

**Settings → General** (terminal) and the **Usage** page (browser) list the same accounts.

Rove finds Magpie from `~/.config/magpie/gateway.json` and asks its loopback gateway for the readings it already holds; this makes no request to a vendor. If the gateway is down, Rove falls back to Magpie's saved `quotas.json` and marks those accounts stale. A reading Magpie took more than a day ago is marked stale too, and is only used for the slot when no fresher account has one. An account Magpie could not read (its card carries `error` or `readError`) is listed as "couldn't read" with no windows, so it never counts as unused quota; refreshing it in Magpie brings it back. When an engine is pointed at Magpie (`ANTHROPIC_BASE_URL` for Claude Code, `openai_base_url` or `model_provider = "magpie"` in Codex's `config.toml`), the slot shows the pool's best account and says it runs through Magpie; otherwise the direct sign-in stays in the slot and the pool is listed under it. Rove reads plan, usage and reset times only, never Magpie's credentials.

Not covered yet: Magpie accounts that report only a balance, and a session sent to Magpie only through a profile's `env`.

## In this section

- [Pick an engine](ENGINES-PICKING.md)
- [Activity badges](ENGINES-ACTIVITY.md)
- [Resume and fork conversations](ENGINES-RESUME.md)
- [Custom engines and protocols](ENGINES-CUSTOM.md)

## See also

- [Configuration](CONFIGURATION.md)
- [API reference](API.md)
- [Mod authoring](MOD-AUTHORING.md)

## Automatic handoff

Automatic switching is off by default. In `rove config`, set `"engineFallback": "codex:gpt-6.3-astra,claude:claude-sonnet-5-5,antigravity"` to opt into that order. Use `rove api engine-list --status` to choose installed engines. Each entry can receive a brief containing your last request, recent conversation and the transcript path. Only list engines you trust with that content and the working directory.

When a listed engine hits its usage limit or exits with a launch error before work begins, Rove tries the first available alternative. It uses the same `add --parent … --no-worktree --handoff-from tab-N` operation as a manual handoff. A child session continues in the same directory and branch. If a launch failed before a conversation existed, Rove passes the pending initial prompt or starts an idle engine when there is no prompt. Rove sends one switch notice and leaves the source conversation intact. Avoid working in both at once.

The preferred engine is eligible at the next handoff after reset. Rove lets an active turn finish. Failed starts and limits without known resets have an hour-long retry window. These timers live in the daemon. A successful handoff is recorded on the source tab until its next turn to prevent replay after a restart.

If a launch error identifies a child that may already be running, Rove stops trying alternatives to avoid duplicate work. Check that child before retrying. Open gates, billing errors and connector sessions do not trigger automatic handoff. If no transcript or backup is available, the normal quota timer can still resume the original session. [Routines](./ROUTINES-SESSIONS.md#engine-fallback) use their next scheduled run instead.
