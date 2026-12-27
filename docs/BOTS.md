# Bots

A bot is a standing personal agent on your machine. It keeps its own home folder (`SOUL.md` and `MEMORY.md`) and answers in one pinned Chat session, using the engine and account you already have.

Use a bot for ongoing work like morning summaries, tracking what waits on you, or answering messages. When a request needs code changed, the bot starts a normal Rove session in a worktree and reports the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

**New bots start in Bypass permissions**, so they run commands and edit files without asking. Their rules tell them to ask before merging, publishing, deleting or messaging. To make a bot ask first, switch **Ask before it acts** on when you create it, or pick another mode under its chat box. The bot keeps that mode across restarts and check-ins. If the saved mode cannot be applied, the bot asks before each step, or does not start.

## Create your first bot

```bash
rove bot create "Scout" --prompt "Each morning, tell me which of my pull requests need me."
```

That creates `~/.rove/bots/scout/`, writes the prompt into its `SOUL.md`, opens its pinned session, and sends its first message. Leave out `--prompt` and the bot asks what it is for.

In Rove on the web or desktop:

1. Click **Bots** in the sidebar, then **New bot**.
2. Pick what it should do: the ready-made **Rove** bot, a role (**PR Watch**, **Daily Brief**, **Researcher**, **Reviewer**), or **Something else**.
3. Change the name or the purpose if you like, then click **Create**.

The bot opens its chat, says in a line or two what it will do, and offers two or three first jobs as a card. Leave **What it is for** empty and the bot asks you instead, then writes your answers into `SOUL.md`.

The rows under the purpose box set the bot up:

| Row | Default | What it sets |
| --- | --- | --- |
| **Engine** | Claude Code | Which [headless engine](./BOTS-ENGINES.md) runs the bot |
| **Connectors** | GitHub only | Shows your GitHub account; Lark and WeChat connect later |
| **Checks in on you** | On | The bot wakes at 10:00, 14:00 and 18:00 |
| **Ask before it acts** | Off | On: steps that need permission wait for you |

Switching **Checks in on you** off stops only the three daily wake-ups. The greeting and your own messages still use quota.

## Talk to a bot

Use its Chat tab, or a shell:

```bash
rove api send --task-id "$(rove bot open scout)" --prompt "what is waiting on me today?"
```

`rove bot open` prints the bot's session id.

## Reuse a purpose as your own role

Open a bot's row menu and choose **Save as role…**, or click **Save as my role** under the purpose box in **New bot**. Your roles are listed first in **New bot** under **Your roles**; the pencil beside one edits or removes it.

**A role keeps a name and the purpose text, and nothing else.** The bot's memory, chats, files, connectors, routines, look and settings are never copied. Rove shows the text for you to edit before saving, so delete anything that belongs to one project. You can keep up to 12 roles.

## Ask a bot to sign up for something

Say "sign me up for Daytona and set it up here". The bot does the whole thing: it picks a way to sign in, reads what the authorize page asks for and presses the button, enters the code, stores the key on your computer and tries the tool once. It tells you where the key is, never the key itself.

It stops and asks when the site wants a card or a payment, wants more access than the job needs, has terms that go beyond the job, needs something only you know, or when it cannot tell which of your accounts to use. It does not work around "are you human" checks or system permission prompts; it asks you to press those.

**Codes by text message (Mac only, off by default).** The first time a site texts a code, the bot asks whether Rove may take it from Messages: **Always**, **Just this once**, or you type it. Rove looks only at messages that arrive after the site was asked, and gives the bot the code and the sender. Turn it on or off in **Settings → Engines → Take codes from Messages**. It needs:

- Full Disk Access for the app Rove runs in, in **System Settings → Privacy & Security**.
- Text Message Forwarding to this Mac, on the iPhone in **Settings → Messages**.

Full Disk Access covers the whole app, so a bot could then read the Messages database by itself. Its rules forbid that, but nothing blocks it. On Windows, Linux, or without the permission, the bot asks you for the code.

## Ask a bot to make a bot

In any bot's chat, say what you want: "make me a bot that sums up my GitHub notifications every morning". The bot asks what it still needs to know, drafts the new bot's `SOUL.md` beside the chat, and shows a card. Choose **Create it** and the new bot appears in the Bots list and says hello in its own chat.

A bot cannot create another bot without that approval, and each approval makes one bot. Ask for a team the same way ("在 Rove 里起这几个 bot", with a post or repository that describes the roles) and you get one **Create it** card per role.

## Commands

```bash
rove bot create NAME [--prompt TEXT | --soul-file PATH] [--hello TEXT] [--id ID]
                     [--engine ENGINE] [--model MODEL] [--effort LEVEL] [--look JSON] [--no-hello] [--json]
rove bot install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot set ID --description TEXT [--json]
rove bot set ID [--model MODEL] [--effort LEVEL] [--json]
rove bot pause ID | resume ID
rove bot due ID [--json]
```

- `ID` defaults to a lowercase ASCII slug of `NAME`. `--engine` takes `claude`, `codex`, or `antigravity`.
- `--hello "…"` gives the bot a first thing to do; `--no-hello` waits for your first message.
- `install` creates a bot from a [bot package](BOTS-PACKAGES.md).
- `list` shows, in this order: id, name, `active` or `paused`, session id, state, how long ago the chat last moved, and the [description](BOTS-MANAGE.md#description). State is `idle`, `working`, `waiting` (it needs you, or a session it started does), `paused` or `error`, and `-` when the daemon is not running. A narrow terminal cuts the description. Scripts should read `--json`.
- `set --description` writes the description yourself; an empty text gives it back to the bot.
- `set --model` is not checked against a list. A model the engine cannot use fails on the bot's next turn.
- `set --effort` takes one of the engine's [levels](ENGINES-PICKING.md#reasoning-effort). A running Codex bot uses it from its next turn, a Claude bot from its next start. Antigravity bots have no effort setting.
- `pause` marks the bot paused in `list`; messages you send directly still go through.
- `due` says whether to bring up [unfinished things](BOTS-CHECKINS.md#things-you-left-unfinished) now, and exits 3 when not. Rove runs it before it wakes the bot.
- Scripts can use `rove api bot-create` ([Create](API-CREATE.md)) or a [Webhooks channel bound to the bot](ROUTINES-INBOX-BOTS.md).

## In this section

- [Group chats](BOTS-GROUPS.md)
- [Who replies in a group](BOTS-GROUPS-REPLIES.md)
- [What a bot sees and does in a group](BOTS-GROUPS-TOOLS.md)
- [Board and hand-off](BOTS-GROUPS-BOARD.md)
- [Cards in the chat](BOTS-CARDS.md)
- [Bot packages](BOTS-PACKAGES.md)
- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Bots on Magpie](BOTS-MAGPIE.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
- [Rename, hide, or delete a bot](BOTS-MANAGE.md)

## See also

- [WeChat](WEIXIN.md) and [Lark](LARK.md): each chat app is one bot's way in
- [Routines](ROUTINES.md): schedule prompts on a cron or event
