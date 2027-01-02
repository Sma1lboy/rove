# Check-ins and home files

Every bot wakes on its own three times a day to check what needs you, and keeps all of its identity, rules, and memory as plain files under `~/.rove/bots/<id>/`.

![Daily 10:00, 14:00, and 18:00 check-ins wake the bot, hide quiet replies, and mark the bot unread when something needs you](assets/automation/bots-checkins.svg)

**Each check-in runs the bot's engine and uses your quota**, three times a day per bot. Turn check-ins off for bots that only answer when you message them.

## Automatic check-ins

By default, a bot wakes at **10:00, 14:00, and 18:00** local time (`0 10,14,18 * * *`):

1. It reads `SOUL.md`. If `SOUL.md` names things to watch, it looks at those; otherwise it looks through what it can read at that moment: your Rove sessions (starting with `rove api context --text`, which lists open questions and sessions waiting on you first), the connectors that are connected, and any other tool it has. It leaves out anything that is not connected.
2. If something is waiting on you, getting worse with time, or about to block what you do next, it tells you that one thing and why it matters, in a sentence or two, and marks the bot unread. It does not send a report of everything it looked at.
3. If nothing needs you, it replies `[quiet]`. Rove hides both the wake-up prompt and the quiet reply, and leaves the bot's face unchanged.

The wording of this prompt comes with Rove: every bot gets the current one when the daemon starts, so updating Rove updates the bots you already have.

If a check-in fires while the bot is busy or waiting on a question card, Rove skips it without queuing it. If the bot's engine has exited, the check-in (or any message to the bot) starts it again in the same conversation first.

### What you let lie

Your bots share a short record of what they told you without being asked.

- What one of them said in the last day, no other bot says again.
- A thing said three times while you were using Rove, and that you never took up, is left alone for seven days. The bot looks for something else instead.
- A resting thing comes back once if it got worse, or if it now blocks something you asked for. When you take it up, the count starts again.

Silence is not taken as a no: you have nothing to rate or to click. The record is `~/.rove/bots/.said.json`, on this computer only. It holds the bot, the time, a few words for the topic and its links, nothing you wrote, and forgets after thirty days.

### Things you left unfinished

When a bot hands you something and you do not get back to it, the bot mentions it once in your chat. It keeps a short list in `memory/open.md`: what it is, where it stopped, and the link.

- It brings it up when its chat has been still for about an hour **and you are using Rove**. If you are away, it waits and brings it up when you are back, however short the absence.
- When you come back after two hours or more, at any hour, one bot with something open may bring it up. An empty list starts no engine and uses no quota.
- When it looked at the list and found nothing worth saying, it does not look again that day, unless the list changed, you wrote to it, a time you named has come, or you were away for four hours or more.
- It is a sentence or two in the bot's own voice, not a question to fill in. Answer however you like ("go on", "in a few days", "never mind") or not at all. Nothing continues or goes out until you answer. Dropped things are not raised again, and nothing is raised more than twice.
- If you named a time ("remind me on Friday at 10"), that time counts instead.
- The message marks the bot unread in Rove. It does not send a push to your phone.

To tell whether you are there, Rove keeps two times on the computer that runs it: `~/.rove/owner-active`, your last click, key press or message in the web app, on the phone or in the terminal, and `~/.rove/owner-back`, when you last came back after four hours or more. An open page, a reconnect or an agent's message does not count. The times are not uploaded, and nothing about what you did is stored.

The reminder is a routine named `<bot>: unfinished things`. It exists only while the list has something on it. Rove keeps it for the bot, so it is not on the Routines page or in the bot panel; `rove api routine-list` still lists it. When the daemon starts and when you come back, Rove dates lines written there without a date (by hand, or by an older Rove) and makes the routine if it is missing. Bots with check-ins off do not bring things up.

### Turn check-ins off

When you create a bot in the web client, switching **Checks in on you** off makes it without the daily check-ins: its check-in routine exists but is off, so it does not wake at 10:00, 14:00 and 18:00. The switch covers only those three wake-ups. The bot still greets you when it is created and answers when you message it, and that work uses your quota as usual. New bots have check-ins on unless you switch them off there.

A bot's check-in shows first under **Routines** in its bot panel, with the time of the next one and a switch that turns it off or back on. It stays hidden from the Routines page and `rove api routine-list`. You can also ask the bot in Chat, or read the `wake` id from `~/.rove/bots/<id>/bot.json` and run:

```bash
rove api routine-update --id <wake-id> --enabled false
```

## Bot home directory

Every bot lives at `~/.rove/bots/<id>/`. All files are plain text. Edit `SOUL.md` or `MEMORY.md` in any editor, and every open conversation of the bot learns what changed with its next message.

| File | Purpose | Who edits it |
| --- | --- | --- |
| `SOUL.md` | Identity, goals, tone, and hard rules | You (bot only when asked) |
| `MEMORY.md` | Index of what the bot remembers, one line per memory ([Memory](BOTS-GROUPS-TOOLS.md#memory)) | Bot and you |
| `memory/<topic>.md` | One memory: name, description, type, last change and text | Bot |
| `AGENTS.md` | Bot rules, Rove skill, disabled connectors | Rove (rewritten on update) |
| `CLAUDE.md` | Points Claude Code at `AGENTS.md` | Rove |
| `.claude/skills/rove`, `.agents/skills/rove` | Bundled Rove skill for CLI calls | Rove |
| `bot.json` | Name, engine, model, session id, `wake` id, pause state | `rove bot` |

Put personal rules in `SOUL.md` instead of `AGENTS.md`, because Rove rewrites `AGENTS.md` when it updates.

## See also

- [Bots overview](BOTS.md)
- [Headless engines and endpoints](BOTS-ENGINES.md)
- [The Bot panel](BOTS-PANEL.md)
- [Routines](ROUTINES.md)
