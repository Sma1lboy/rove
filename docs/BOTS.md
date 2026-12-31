# Bots

A bot is a standing personal agent on your machine. It keeps its own home folder (`SOUL.md` and `MEMORY.md`) and answers in one pinned Chat session, using the engine and account you already have.

Use a bot for ongoing work like morning summaries, tracking what waits on you, or answering messages. When a request needs code changed, the bot starts a normal Rove session in a worktree and reports the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

**New bots start in Bypass permissions**, so they run commands and edit files without asking. Their rules tell them to ask before merging, publishing, deleting or messaging. To make a bot ask first, switch **Ask before it acts** on when you create it, or pick another mode under its chat box. The bot keeps that mode across restarts and check-ins. If the saved mode cannot be applied, the bot asks before each step, or does not start.

## Create your first bot

```bash
rove bot create "Scout" --prompt "Each morning, tell me which of my pull requests need me."
```

Bots use Claude Code. If you have only Codex, add `--engine codex`.

That creates `~/.rove/bots/scout/`, writes the prompt into its `SOUL.md`, opens its pinned session, and sends its first message. Leave out `--prompt` and the bot asks what it is for.

In Rove on the web or desktop:

1. Click **Bots** in the sidebar. If you already have a bot, click **New bot**.
2. Pick the ready-made **Rove** bot or a role (**PR Watch**, **Daily Brief**, **Researcher**, **Reviewer**), then click **Set up** with its name, for example **Set up Daily Brief**. To describe your own, click **Custom bot** at the top.
3. For a role, change the name or the purpose if you like, then click **Create**. For the Rove bot, click **Add**.

The bot opens its chat, says in a line or two what it will do, and offers two or three first jobs as a card. Leave the large text box empty and the bot asks you instead, then writes your answers into `SOUL.md`.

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

`rove bot open` prints the bot's session id. Every other command is in [Bot commands](BOTS-CLI.md).

## Reuse a purpose as your own role

Open a bot's row menu and choose **Save as role…**, or click **Save as my role** under the purpose box in **New bot**. Your roles are listed first in **New bot** under **Your roles**; the pencil beside one edits or removes it.

**A role keeps a name and the purpose text, and nothing else.** The bot's memory, chats, files, connectors, routines, look and settings are never copied. Rove shows the text for you to edit before saving, so delete anything that belongs to one project. You can keep up to 12 roles.

## Ask a bot to make a bot

In any bot's chat, say what you want: "make me a bot that sums up my GitHub notifications every morning". The bot asks what it still needs to know, drafts the new bot's `SOUL.md` beside the chat, and shows a card. Choose **Create it** and the new bot appears in the Bots list and says hello in its own chat.

A bot cannot create another bot without that approval, and each approval makes one bot. Ask for a team the same way ("在 Rove 里起这几个 bot", with a post or repository that describes the roles) and you get one **Create it** card per role.

## In this section

- [Group chats](BOTS-GROUPS.md)
- [Who replies in a group](BOTS-GROUPS-REPLIES.md)
- [What a bot sees and does in a group](BOTS-GROUPS-TOOLS.md)
- [Board and hand-off](BOTS-GROUPS-BOARD.md)
- [Reactions](BOTS-REACTIONS.md)
- [Cards in the chat](BOTS-CARDS.md)
- [Bot packages](BOTS-PACKAGES.md)
- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Bots on Magpie](BOTS-MAGPIE.md)
- [The Bot panel](BOTS-PANEL.md)
- [Answer a bot's questions](BOTS-QUESTIONS.md)
- [Several conversations with one bot](BOTS-CONVERSATIONS.md)
- [Choose which bot answers](BOTS-CONNECTORS.md)
- [Bot faces](BOTS-FACES.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
- [Rename, hide, or delete a bot](BOTS-MANAGE.md)
- [Bot commands](BOTS-CLI.md)

## See also

- [WeChat](WEIXIN.md) and [Lark](LARK.md): each chat app is one bot's way in
- [Routines](ROUTINES.md): schedule prompts on a cron or event
