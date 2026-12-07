# Bots

A bot is a personal agent that stays around. It has its own directory, a file that says who it is, a file where it keeps what it has learned, and one pinned session it always answers in. It runs on your machine with the engine and subscription you already use.

Use one for the work that is not a single coding task: "what is waiting on me today", a summary every evening, a question from a colleague. When a request needs code changed, the bot starts a normal Rove session for it and passes the result back.

## Make one

In Rove on the web, **Bots** in the side list (or the **+** on the Bots group) opens the New bot dialog. Type a name and press Create. Rove opens the new bot's session and the bot speaks first: it says hello and asks what you most want its help with. Pick an answer, or type your own, and it writes that into its `SOUL.md`. The dialog also offers the **Rove** bot until you have added it.

The **Rove** bot is a ready-made one for Rove itself. Ask it what your sessions are doing, have it start one, set up a routine or connect a chat app, or ask how something in Rove works; it does these with `rove api` and tells you what it did. It is a good first bot if you are new to Rove.

Adding a bot needs Claude Code installed on the machine. Without it the dialog says so and makes nothing.

From a shell:

```bash
rove bot create "Butler"
```

`create` writes the bot's home, `~/.rove/bots/butler/`, gives it a pinned session in that directory, sends it its first message and prints the session's task id. The bot greets you and asks what you want its help with, as it does from the dialog; you do not send anything to start it. `--no-hello` skips the first message and leaves the bot waiting for yours.

`rove bot open butler` prints the task id again; if the session was deleted, it makes a new one.

An agent or a script does the same with `rove api bot-create --name "Butler"`, which returns `{ bot, home, taskId, created, greeted }`. `--prompt TEXT` says what the bot is for, `--hello TEXT` replaces the first message, and `--template rove` adds the Rove bot. `rove api bots` lists the bots on the machine.

Talk to it from the session's tab in Rove, or from a shell:

```bash
rove api send --task-id <task id> --prompt "what is waiting on me today?"
```

## The engine

A new bot runs Claude Code without its terminal screen. Rove starts your installed `claude` through the Claude Agent SDK and gets the conversation as data: each piece of the reply as it is written, each tool call, each permission question. Chat draws from that, so a reply appears word by word and does not jump when the terminal redraws. Your login, settings, hooks, skills and `CLAUDE.md` are the ones `claude` already uses. The engine is listed as **Claude (headless)**.


By default a bot uses the account Claude Code is signed in to. To send bots somewhere else, such as your own gateway, open Settings → Engines → Bots and fill in the endpoint (an Anthropic-compatible address), its key and, if the endpoint wants its own model names, a model. A running bot uses the change the next time its engine starts. In a bot's chat, the chip next to the mode switches the model for that conversation; engines other than Claude are not offered to bots yet. `/clear` restarts the bot's engine with an empty conversation.
A bot starts in Bypass permissions, so it does not stop to ask before running a tool. In Chat, the mode chip switches it to Ask first, Accept edits, Plan or Auto, Stop interrupts the turn, and a permission question or a question from the bot shows as a card with its choices. The bot's terminal tab shows the same conversation as plain text; you can type there too, `Esc` interrupts, and a number answers a question.

`--engine` on `create` picks another engine: `--engine claude` for Claude Code in its usual terminal, `--engine codex` for Codex. Those bots use the Chat every other session uses, which reads the engine's terminal.

## In Rove on the web

Bots sit in their own **Bots** group at the top of the session list, each with a face and one line that says what it is doing: working, idle, or how many questions are waiting on you. A bot opens in the Chat view; the Chat button switches to its terminal.

The **Bot** panel on the right lists the questions it is waiting on (answer them there or from the card above the message box), the sessions it started, the routines that wake it, which of Lark, WeChat and GitHub are connected, and `SOUL.md` and `MEMORY.md`. The pencil on a file opens it for editing; Save writes it to the bot's home.

## What is in the home

| File | What it is | Who edits it |
| --- | --- | --- |
| `SOUL.md` | Who the bot is, what it is for (your answer to its first question), how it talks, what it never does | You. The bot changes it only when you ask |
| `MEMORY.md` | What it has learned, one line per fact | The bot, and you |
| `memory/<topic>.md` | Detail behind a line in `MEMORY.md` | The bot |
| `AGENTS.md` | How it works: read the two files and the rove skill first, send code changes to a worker, ask before anything irreversible | You, rarely |
| `CLAUDE.md` | One line that points Claude Code at `AGENTS.md` | Nobody |
| `.claude/skills/rove`, `.agents/skills/rove` | Rove's own skill, copied in so the bot reads it before it runs a Rove command | Rove |
| `bot.json` | The bot's record: name, engine, session, paused | `rove bot` |

All of it is plain text. Edit `SOUL.md` in any editor and the bot reads the new version at the start of its next conversation.

## Commands

```bash
rove bot create NAME [--id ID] [--engine ENGINE] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot pause ID
rove bot resume ID
```

`NAME` can be in any language. `ID` is lowercase ASCII and is made from `NAME` when you do not give one; a name with no ASCII letters gets `bot-<hex>`.

`pause` marks the bot as paused and `list` shows it. A message you send yourself still goes through.

## Related

- [WeChat](WEIXIN.md) and [Lark](LARK.md): message an agent from a chat app
- [Routines](ROUTINES.md): run a prompt on a schedule or an event
