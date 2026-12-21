# Engine profiles

A profile is a second sign-in for the same engine, such as a work and a personal Claude account. Each session picks the one it runs on.

![A work profile beside the default Claude setup: the sign-in is separate, skills and plugins are shared, and settings.json is copied with the profile's own values on top](assets/sessions/engine-profiles.svg)

## Add a profile

1. Open **Settings → Engines** and choose the engine. In the browser, open **Profiles**. In the TUI, press `p`.
2. Name it, for example `work`.
3. Start a session on it:

```bash
rove api add --repo "$PWD" --command claude --profile work --prompt "Audit the auth flow"
```

The first session asks you to sign in. The sign-in stays with the profile. Restarting the session keeps the profile.

The New session page has no profile menu yet, so use `--profile`.

## Give a profile its own settings

Run `rove config` and edit `engineProfiles`:

```json
{
  "engineProfiles": {
    "work": {
      "vendor": "claude",
      "env": { "ANTHROPIC_BASE_URL": "https://proxy.corp.example" },
      "settings": { "model": "opus" }
    }
  }
}
```

| Key | What it does |
|---|---|
| `vendor` | The engine id. Required |
| `description` | A note shown in `engine-list` |
| `env` | Environment variables for its sessions |
| `settings` | Claude Code and Codex: values written into the profile's `settings.json` or `config.toml`, winning over what is there |

## What is shared

| | Compared with your default setup |
|---|---|
| Sign-in | Separate. Never copied |
| Skills | Shared, and plugins too on Claude Code |
| Claude Code `settings.json` | Copied, then the profile's own values win |
| Codex `hooks.json` | Copied |
| Codex `config.toml` | Not copied. The profile's own values go in |

This works for Claude Code, Codex, Copilot, Kimi, Pi and OMP. On other engines a profile only sets `env`.

Removing a profile in Settings keeps its folder and sign-in on disk, under `~/.rove/profiles/<engine>/<name>/`.

## If it fails

| Error | Meaning |
|---|---|
| `PROFILE_NOT_FOUND` | No profile has that name |
| `PROFILE_VENDOR_MISMATCH` | The profile belongs to another engine |

## See also

- [Quota across accounts](ENGINES-QUOTA.md): see what each profile has left
- [Configuration reference](CONFIGURATION-REFERENCE.md)
