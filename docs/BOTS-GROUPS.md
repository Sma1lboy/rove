# Group chats

A group chat puts two to six of your bots in one thread. Use it to get several answers to one question, or to pass one bot's answer to the next.

![You mention Scout and Writer in a three-bot group: Scout replies first, Writer replies second and sees Scout's reply, the bot you did not mention stays quiet, and a message you send meanwhile waits in the queue](assets/automation/bots-groups.svg)

**Every bot that replies spends its own engine quota.** `@everyone` in a six-bot group is six replies, and **Discuss** doubles that.

## Start a group

1. Click the people icon beside **Bots** in the sidebar (**New group**).
2. Pick two to six bots. The first one you pick replies by default.
3. Name the group or keep the suggested name, then click **Start chat**.

To add one bot to a group, choose **Add to group** at the top of its chat or in its menu. **Make a new bot** in the dialog creates one and returns you to the same draft.

Groups show under **Bots** in the sidebar and in **Bots → Groups**.

## Pick who replies

| You write | Who replies |
|---|---|
| A plain message | The default replier |
| `@Scout …` | Scout |
| `@Scout … @Writer …` | Each once, in mention order |
| `@everyone …` | Every member, in the order you picked them |

```text
@Scout find the gaps. @Writer turn the findings into a checklist.
```

The composer shows who will answer before you send. Each bot sees the replies before it. Only your messages start replies, so a bot that mentions another bot starts nothing. An unavailable bot gets a status line and the others carry on.

**Discuss** (the speech-bubbles button) runs two rounds: the named bots reply, then each answers the others once. Name nobody to include everyone. Naming one bot is refused. It switches off after each message.

## While bots are replying

- Send again and the message waits above the composer, up to five. Waiting messages go out in order. Remove one with **×**.
- **Stop the next replies** skips replies that have not started. The running one finishes.
- If the group's members change first, a waiting message shows **Not sent: the group changed**.
- If Rove restarted during a reply, waiting messages stay until you choose **Send the waiting messages in order**.

## Attach files

Add up to five files per message with the paperclip, by pasting, or by dropping them. Bots read text files, up to 32 KB across the message. Images, PDFs, and files over 256 KB are passed by name only. The composer tells you which before you send.

## What a bot sees

A group reply is a fresh conversation with that bot's engine, model, and `SOUL.md`. It gets your message and up to eight earlier group turns. It does not get your private chats with the bot or its `MEMORY.md`.

Bots in a group cannot ask for tool approval or open files. Use a bot's private chat for approvals, images, and PDFs. Lark and WeChat still reach one bot, not a group.

## Edit or dissolve

Tap the group's name for **Members and details**. The **⋯** menu has **Edit group**, to rename it or add and remove bots (at least two stay), and **Dissolve group**. Both are refused while a reply is running.

Dissolving removes the group from Bots and the sidebar. Its bots, your private chats with them, and the saved messages under `~/.rove/bot-groups/` stay.

## See also

- [Bots](BOTS.md): create the bots a group needs
- [Headless engines and endpoints](BOTS-ENGINES.md): which engine and quota each reply uses
