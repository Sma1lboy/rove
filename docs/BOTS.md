# Bots

A bot is a personal agent that stays around. It has its own directory, a file that says who it is, a file where it keeps what it has learned, and one pinned session it always answers in. It runs on your machine with the engine and subscription you already use.

Use one for the work that is not a single coding task: "what is waiting on me today", a summary every evening, a question from a colleague. When a request needs code changed, the bot starts a normal Rove session for it and passes the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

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

## Install one from a package

A bot package is one JSON file that says what a bot is:

```json
{ "name": "Scout", "id": "scout", "prompt": "Each morning, tell me which of my pull requests need me." }
```

```bash
rove bot install https://example.com/scout.json
```

`install` reads the file over https, or from a path on disk, and then does what `create` does: home, session, first message. `prompt` goes into the bot's `SOUL.md` under "What I am for"; `id` is optional. Other keys are ignored, so a package can also carry a description or an avatar for a page that lists it. `rove api bot-create --from <address>` is the same for an agent or a script.

A package tells an agent what to do on your machine, and a new bot starts in Bypass permissions. Read the `prompt` before you install a package someone else wrote.

To bring over an assistant you set up in another product, paste its instructions into the `prompt` of a package and install that.

Talk to it from the session's tab in Rove, or from a shell:

```bash
rove api send --task-id <task id> --prompt "what is waiting on me today?"
```

## The engine

A bot runs Claude Code, Codex or Antigravity without its terminal screen. Rove gets the conversation from the engine as data: each piece of the reply as it is written, each tool call, each permission question. Chat draws from that, so a reply appears word by word and does not jump when the terminal redraws. Your login, settings, hooks, skills and instruction files are the ones the engine already uses.

- **Claude** (the default) runs your installed `claude` through the Claude Agent SDK.
- **Codex** runs your installed `codex` through `codex app-server`.
- **Antigravity** runs your installed `agy` through `agy acp` (the Agent Client Protocol). Its question tool shows as a card; the choice you pick goes back as your answer.

Engines that cannot run this way are not offered to bots. `rove bot create --engine codex` or `rove api bot-create --engine codex` picks Codex, `--engine antigravity` picks Antigravity; any other engine is refused.

A bot starts in Bypass permissions, so it does not stop to ask before running a tool. In Chat, the mode chip switches the mode: Claude has Ask first, Accept edits, Plan and Auto; Codex has Ask first (asks before commands that leave its sandbox) and Auto (never asks, stays in the sandbox); Antigravity has Ask first, Accept edits, Auto and Plan. Stop interrupts the turn, and a permission question or a question from the bot shows as a card with its choices. The bot's terminal tab shows the same conversation as plain text; you can type there too, `Esc` interrupts, and a number answers a question.

The chip next to the mode shows the bot's engine and model. Pick **Model** to switch the model; the next message uses it. Pick another engine to move the bot to it. Rove says what happens first: the conversation stays with the engine it was on, and the bot continues in the other engine's own conversation. Codex picks up the last conversation it had with this bot; Claude starts a new one. `SOUL.md`, `MEMORY.md` and the rest of the home do not change. Only installed engines are listed.

`/clear` starts an empty conversation on the same engine.

By default a Claude bot uses the account Claude Code is signed in to. To send Claude bots somewhere else, such as your own gateway, open Settings → Engines → Claude bots and fill in the endpoint (an Anthropic-compatible address), its key and, if the endpoint wants its own model names, a model. A running bot uses the change the next time its engine starts. Codex bots use Codex's own sign-in and `~/.codex/config.toml`, and Antigravity bots use the account `agy` is signed in to.

Bots made with an earlier Rove ran on an engine called **Claude (headless)**. Rove moves them to Claude the next time it opens their session, and they keep their conversation.

## In Rove on the web

Bots sit in their own **Bots** group at the top of the session list, each with a face and one line that says what it is doing: working, idle, or how many questions are waiting on you. A bot opens in the Chat view; the Chat button switches to its terminal.

### Its face

A bot's face shows what it is doing: idle, working, waiting on you, or done with something you have not looked at yet. The Rove bot is the orange-haired character. Every other bot's face is built in the New bot dialog, and changed later with **Change look** in the bot's right-click menu in the sidebar, from a hairstyle, a hair colour and extras such as glasses or headphones.

A bot can also bring its own picture. Put `avatar/idle.svg` (or `.png`, `.webp`, `.gif`, `.jpg`; under 512 KB) in the bot's home and Rove shows it, moving it a little for working, waiting and done. `avatar/working.*`, `avatar/waiting.*` and `avatar/done.*` replace that motion with pictures of their own. An SVG may carry its own CSS animation. The Rove bot knows this layout: ask it to draw a face for itself or for another bot.

The **Bot** panel on the right lists the questions it is waiting on (answer them there or from the card above the message box), the sessions it started, the routines that wake it, which of Lark, WeChat and GitHub are connected, and `SOUL.md` and `MEMORY.md`. The pencil on a file opens it for editing; Save writes it to the bot's home. The sparkle beside it asks the bot to make the change: say what should be different in a line and it is sent to the bot as a message.

Each connected connector has a switch on its card. Off means this bot does not use it: the bot's `AGENTS.md` lists the connectors turned off, and a bot that is running is told at once in a message you do not see. The connector itself stays connected for everything else. This is an instruction to the bot, not a lock: the bot's machine still holds the credentials. The WeChat card also says where WeChat messages go; press that line to send them to this bot or back.

## Check-ins

A bot is woken three times a day, at 10:00, 14:00 and 18:00 local time, without you writing to it. It reads `SOUL.md`: if that names things it looks after, it checks those; otherwise it looks at what your connected connectors hold for you. If something needs you it says so in the chat and the bot shows as unread. If nothing does, it stays silent: the wake-up message and its empty answer are not shown, and the bot's face does not change.

- The routine behind it belongs to the bot and is not shown anywhere: not under **Up next** in the Bot panel, not on the Routines page, not by `rove api routine-list`. Its id is `wake` in the bot's `bot.json`; `rove api routine-update --id <that id> --enabled false` turns it off, or ask the bot to.
- A check-in that comes due while the bot is working or waiting on a question card is skipped, not queued.
- Each check-in is one model call on the bot's engine, so three a day for every bot. Turn it off for bots that do not need it.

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
