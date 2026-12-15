# Check-ins and home files

Every bot wakes on its own three times a day to check what needs you, and keeps all of its identity, rules, and memory as plain files under `~/.rove/bots/<id>/`.

![Daily 10:00, 14:00, and 18:00 check-ins wake the bot, hide quiet replies, and mark the bot unread when something needs you](assets/automation/bots-checkins.svg)

**Each check-in makes one model call on the bot's engine** (three calls a day per bot). Turn check-ins off for bots that only answer when you message them.

## Automatic check-ins

By default, a bot wakes at **10:00, 14:00, and 18:00** local time (`0 10,14,18 * * *`):

1. It reads `SOUL.md`. If `SOUL.md` names things to watch, it looks at those; otherwise it looks through what it can read at that moment: your Rove sessions (starting with `rove api context --text`, which lists open questions and sessions waiting on you first), the connectors that are connected, and any other tool it has. It leaves out anything that is not connected.
2. If something is waiting on you, getting worse with time, or about to block what you do next, it tells you that one thing and why it matters, in a sentence or two, and marks the bot unread. It does not send a report of everything it looked at.
3. If nothing needs you, it replies `[quiet]`. Rove hides both the wake-up prompt and the quiet reply, and leaves the bot's face unchanged.

The wording of this prompt comes with Rove: every bot gets the current one when the daemon starts, so updating Rove updates the bots you already have.

If a check-in fires while the bot is busy or waiting on a question card, Rove skips it without queuing it. If the bot's engine has exited, the check-in (or any message to the bot) starts it again in the same conversation first.

### Turn check-ins off

When you create a bot in the web client, the switch on the check-in line under **Before you create it** makes it without the daily check-ins: its check-in routine exists but is off, so it does not wake at 10:00, 14:00 and 18:00. The switch covers only those three wake-ups. The bot still greets you when it is created and answers when you message it, and that work uses your quota as usual. New bots have check-ins on unless you switch them off there.

A bot's check-in shows first under **Routines** in its bot panel, with the time of the next one and a switch that turns it off or back on. It stays hidden from the Routines page and `rove api routine-list`. You can also ask the bot in Chat, or read the `wake` id from `~/.rove/bots/<id>/bot.json` and run:

```bash
rove api routine-update --id <wake-id> --enabled false
```

## Bot home directory

Every bot lives at `~/.rove/bots/<id>/`. All files are plain text. Edit `SOUL.md` or `MEMORY.md` in any editor, and the bot reads the new version on its next conversation; save it from the Bot panel and a running bot rereads it at once.

| File | Purpose | Who edits it |
| --- | --- | --- |
| `SOUL.md` | Identity, goals, tone, and hard rules | You (bot only when asked) |
| `MEMORY.md` | Learned facts, one line each | Bot and you |
| `memory/<topic>.md` | Detailed notes behind `MEMORY.md` lines | Bot |
| `AGENTS.md` | Bot rules, Rove skill, disabled connectors | Rove (rewritten on update) |
| `CLAUDE.md` | Points Claude Code at `AGENTS.md` | Rove |
| `.claude/skills/rove`, `.agents/skills/rove` | Bundled Rove skill for CLI calls | Rove |
| `bot.json` | Name, engine, model, session id, `wake` id, pause state | `rove bot` |

Put personal rules in `SOUL.md` instead of `AGENTS.md`, because Rove rewrites `AGENTS.md` when it updates.

## See also

- [Bots overview](BOTS.md)
- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md)
- [Routines](ROUTINES.md)
