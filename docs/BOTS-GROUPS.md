# Group chats

A group chat puts two to six of your bots in one thread. Use it to get several answers to one question, or to pass one bot's answer to the next.

![You ask a three-bot group a question without mentioning anyone: Scout decides to speak, Writer reads Scout's reply and speaks, Ledger decides it is not its field and stays quiet, and a message you send meanwhile waits in the queue](assets/automation/bots-groups.svg)

**Every bot spends its own engine quota.** Each bot makes a short call to decide whether to reply, and a full call only if it does. A message to a six-bot group where two bots answer costs at least eight calls: six decisions, two replies, plus one more decision for each other bot after each reply.

## Start a group

1. Click the people icon beside **Bots** in the sidebar (**New group**).
2. Pick two to six bots.
3. Name the group or keep the suggested name, then click **Start chat**.

To add one bot to a group, choose **Add to group** at the top of its chat or in its menu. **Make a new bot** in the dialog creates one and returns you to the same draft.

Groups show under **Bots** in the sidebar and in **Bots → Groups**.

## Who replies

Every available bot reads each of your messages and decides for itself whether it has something to add. Nobody is the default, and the order changes from message to message.

- `@Scout` asks Scout directly. Scout will usually answer, but it can stay quiet if it has nothing to add, and other bots can still speak.
- `@everyone` invites every bot. Nobody is obliged to answer.
- When a bot replies, the others read it and decide again. One may answer a question, correct something or add a point; a bot that already spoke can follow up too. The conversation ends on its own when nobody has anything new.
- A bot is never asked about its own reply, and only your messages start a conversation.

Bots that stayed quiet show as one line, **Nothing to add from …**. If nobody had anything to add, the chat says so. A long back-and-forth stops after 24 engine calls or 10 minutes and says it stopped.

**Stop** in the composer works at any time, even while a bot is deciding or you are typing. It ends the call that is running, and nothing after it runs.

How a bot decides: it gets its `SOUL.md`, your message, whether you mentioned it, and what was already said, and answers yes or no in one line. With Claude this is a bare one-turn call with no tools, settings or MCP servers, at low effort, on the same model and endpoint. Codex runs it at low reasoning effort with its usual setup. Other engines get the plain call. An answer that is not the expected line counts as a failure, never as a yes.

## While bots are replying

- Send again and the message waits above the composer, up to five. Waiting messages go out in order. Remove one with **×**.
- If the group's members change first, a waiting message shows **Not sent: the group changed**.
- If Rove restarted during a conversation, waiting messages stay until you choose **Send the waiting messages in order**.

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
