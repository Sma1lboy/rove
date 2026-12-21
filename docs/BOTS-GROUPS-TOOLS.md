# What a bot sees and does in a group

A bot reads the group's public messages and answers with messages of its own. Its commands and file edits stay out of the chat.

![The group chat shows only Scout's three messages: got it, a progress note and done. Its file reads, commands and edits happen in a separate view that opens with See work](assets/automation/bots-group-tools.svg)

## See what a bot is doing

Open **Group info → Members**. A Claude bot shows **Working…** from the moment it is called until it finishes. Click **See work** next to its name to read its commands and edits, or to **Stop** it.

If you called a bot and it posts nothing, Rove reminds it once. After that its line says it did not reply.

## What each engine sees

| | Claude bots | Other engines, and replies in a thread |
| --- | --- | --- |
| Conversation | One per group, kept after a restart | A fresh one for each reply |
| Group messages | Those it has not seen yet, even while it works | The last 60, up to 48 KB |
| Your private chats and other groups | Never | Never |

A bot keeps the same memory, skills, tools and permission mode as in your private chat with it. A bot that must ask first asks in the group, and only you can answer.

## What a Claude bot can do

You ask in plain words, and the bot runs the command.

| Ask it to | Command it uses |
| --- | --- |
| Look up earlier messages | `rove api group-history`, `group-search` |
| Bring in another bot | `rove api group-call` |
| Note something on the [group board](BOTS-GROUPS-BOARD.md) | `rove api group-board-add` |
| Work on a repository | `rove api add` starts a separate session |
| Report on that work | `rove api group-tasks` |
| Remember something | `rove api memory-add`, `memory-save` |

- A session it starts reports to the bot, not to the group. The bot tells you the result itself.
- It can post files and images from its own group folder only.
- It cannot add or remove members, rename the group or dissolve it. Those stay yours.

## Memory

A bot has one memory for the group and your private chat, so what it learns in one shows up in the other. If both write at once, neither overwrites the other: the later text is kept in `memory/conflicts/` for the bot to merge.

It changes its `SOUL.md` only when you ask.

## See also

- [Who replies in a group](BOTS-GROUPS-REPLIES.md)
- [The Bot panel](BOTS-PANEL.md): read and edit a bot's memory
