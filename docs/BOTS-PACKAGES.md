# Bot packages

A bot package is one JSON file that describes a [bot](BOTS.md): its name, what it is for, and optionally its routines. Use one to share a bot, or to bring an assistant over from another tool.

![One JSON file with name, prompt, routines and requires: requires is checked first, then prompt becomes the bot's SOUL.md and each routine becomes a routine named after the bot](assets/automation/bots-packages.svg)

**Read a package you did not write before installing it.** Rove writes its `prompt` or `soul` straight into `SOUL.md`, and a routine's `precheck` is a shell command that runs on your machine on every firing.

## Install one

Save this as `scout.json`:

```json
{ "name": "Scout", "id": "scout", "prompt": "Each morning, tell me which of my pull requests need me." }
```

```bash
rove bot install scout.json
```

The argument is a local path or an `https://` URL. The bot is created, opens its pinned session and sends its first message, the same as `rove bot create`.

## Fields

| Field | Value | What it does |
| --- | --- | --- |
| `name` | Text, required | The bot's name |
| `id` | Lowercase ASCII | The home folder name; made from `name` if absent |
| `prompt` | Text | Goes into `SOUL.md` under "What I am for" |
| `soul` | Up to 8,000 characters | The whole `SOUL.md`; wins over `prompt` |
| `routines` | Up to 5 | Routines that send a prompt into the bot's chat |
| `requires` | Object | What must be set up before the install |

Extra fields are ignored.

## Bring routines

```json
{
  "routines": [
    { "name": "Review queue", "schedule": "*/15 * * * *", "prompt": "Look at PRs waiting on my review.", "precheck": "gh search prs --review-requested=@me --state=open | grep -q ." },
    { "name": "CI broke", "events": ["ci_failed"], "eventFilter": { "branch": "main" }, "prompt": "Say what broke and who touched it last." },
    { "name": "Site down", "schedule": "*/5 * * * *", "prompt": "The site stopped answering. Find out why.", "precheck": "./check-site.sh", "fireOn": "break" }
  ],
  "requires": { "connectors": ["github"], "mods": ["issues"], "cli": ["gh"] }
}
```

Each entry becomes a routine named `<bot name>: <name>`. It needs a `schedule`, `events`, or both.

| Key | Same as | Notes |
| --- | --- | --- |
| `schedule` | A cron expression | [Schedules](ROUTINES-SCHEDULE.md) |
| `events` | `routine-create --event` | `ci_failed`, `pr_review_requested`, `issue_opened`, `webhook`, `local` |
| `eventFilter` | `--event-branch`, `--event-name`, `--event-action` | `{ branch?, name?, action? }` |
| `precheck` | `--precheck` | Non-zero exit skips the run |
| `fireOn` | `--precheck-fire-on` | `pass` (default), `change`, `recover`, `break` |

A precheck runs in the bot's home, `~/.rove/bots/<id>/`, and `$ROVE_ROUTINE_DIR` names that folder. Pause or delete the routines in **Routines**; deleting the bot deletes them.

## Require a setup

`requires` is checked before anything is made: `connectors` (`github`, `lark`, `weixin`), `mods` (mod ids) and `cli` (commands on `PATH`). If one is missing, the install stops with `BOT_REQUIREMENTS_MISSING` and says how to set it up.

## See also

- [Routines](ROUTINES.md) and [Precheck](ROUTINES-PRECHECK.md)
- [Events](ROUTINES-EVENTS.md): what each event kind needs
