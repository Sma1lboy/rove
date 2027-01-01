# Group chats

A group chat puts two to six of your bots in one thread. Use it to get several answers to one question, or to pass one bot's answer to the next.

![You ask a three-bot group a question without mentioning anyone: Scout decides to speak, Writer reads Scout's reply and speaks, Ledger decides it is not its field and stays quiet, and a message you send meanwhile waits in the queue](assets/automation/bots-groups.svg)

**Every bot spends its own engine quota.** A bot you call makes one full call. Every other bot makes a short call to decide whether to reply, and a full call only if it does. `@Scout` in a four-bot group costs four calls: Scout's reply and three decisions. "好的，那就这么办" costs none.

## Start a group

1. Click the people icon beside **Bots** in the sidebar (**New group**).
2. Pick two to six bots.
3. Name the group or keep the suggested name, then click **Start chat**.

To add one bot to a group, choose **Add to group** at the top of its chat or in its menu, then click the group.

Groups show under **Bots** in the sidebar and in **Bots → Groups**. Each row shows the newest message and who said it. Three dots mean a bot there is writing a reply.

## Who replies

| You write | Who answers |
| --- | --- |
| `@Scout …`, or "Scout, …" at the start | Scout, straight away |
| `@everyone`, "大家好", "hi everyone" | Every bot |
| A question with no @ | Each bot decides; those it concerns answer |
| "好的", "收到", "ok" | Nobody, and no call is made |

Replies appear as they are written. Each one has its own stop button, and a message that starts with "stop", "wait" or "等等" stops them all. The full rules are in [Who replies in a group](BOTS-GROUPS-REPLIES.md).

## The chat

Hover a message (tap it on a phone, or Tab to it) for five actions:

- **Reply** quotes the message in one line. Replying to a bot's message reaches that bot.
- **Thread** opens the message in the side panel with its own replies and composer.
- **Add to board** keeps the message on the group's board.
- **Hand off…** sends that one message to a Kanban card or a session.
- **Copy** copies its text.

A bot may put an [emoji on your message](BOTS-REACTIONS.md). In a group it shows next to your message with the faces of the bots that chose it.

To answer only part of a message, select the words (hold them on a phone) and click **Quote** beside them. They go into the message box as a quote.

A bot can link its files by full path. A link opens the file in that bot's own chat, with a way back to the group; pictures and recordings show in the message. Two bots can have a file of the same name: each message opens the one of the bot that sent it.

The board and hand-off are in [Board and hand-off](BOTS-GROUPS-BOARD.md).

Reading back up doesn't move when new messages arrive; **Latest** takes you down again.

### Find an old message

The magnifier in the header (on a phone, **Search messages** in the group menu) searches this group, threads included. Type a word, a number or a few words in any order.

Click a result and the chat shows that message with the few around it. **Back to where you were** returns to the place you were reading. When the list ends with "Checked back to" a date, **Search earlier** continues from there.

## Group info

The button beside **⋯** opens a column on the right (on a phone, **⋯ → Group info**):

- **Members**: click a bot to put `@name` in the composer. The pencil on your own row changes your avatar.
- **Board**: the group's todos, decisions, points and links.
- **Threads**: every thread, newest first.
- **Group**: **Edit group** and **Dissolve group**.

## Attach files

Add up to five files per message with the paperclip, by pasting, or by dropping them. Bots read text files, up to 32 KB across the message. Images, PDFs, and files over 256 KB are passed by name only. The composer tells you which before you send.

## Edit or dissolve

The **⋯** menu, **Group info** and the right-click menu on the group's sidebar row all have **Edit group**, to rename it or add and remove bots (at least two stay), and **Dissolve group**. Both are refused while a reply is running.

Dissolving removes the group from Bots and the sidebar. Its bots, your private chats with them, and the saved messages under `~/.rove/bot-groups/` stay.

## See also

- [Bots](BOTS.md): create the bots a group needs
- [Headless engines and endpoints](BOTS-ENGINES.md): which engine and quota each reply uses
