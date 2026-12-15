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

It works like a group chat with people. Whoever you **@** answers; the others chime in only when the topic is theirs.

- `@Scout` means Scout answers. It replies straight away, without deciding first. If Scout is unavailable, fails or you stop it, the chat says so.
- `@everyone` means every bot answers. So does greeting or asking the whole group in your own words: "大家好", "各位，明天几点开会？", "你们能帮忙吗？", "hi everyone", "All, …". A quote, a code span, a link, "all tests passed", "我跟大家说过了" or a thank-you does not count.
- A greeting gets a short greeting back, not a list of what the bot can do, and bots don't thank or agree with each other.
- Every other bot still reads the message and decides for itself. It joins only if the topic is close to its role, its current work or what was said before, and it has something new. It does not reply just to agree, add something general or be polite.
- With no **@** there is no default bot. Each one decides. If nobody claims a clear question, request, greeting or "anyone here?", the bot whose role fits best answers it; ties go round in turn. "好的", "收到", "ok" or "不用回复" get no reply, whatever the bots say. A question such as "这次不用回滚吗？" still gets an answer.
- When a bot replies, the others read it and decide again, the bot you mentioned included: it answers again only if there is something new for it. An **@** in a bot's reply does not make another bot answer. The conversation ends on its own when nobody has anything new.
- A bot is never asked about its own reply, and only your messages start a conversation.

Bots that stay quiet leave no line in the chat. Errors, unavailable bots, a stopped bot, and the 24-call or 10-minute limit still show.

Above the composer, a strip shows the faces of the bots typing right now (up to three, then **+N**). A bot counts as typing only once the first words of its reply arrive from its engine; deciding, waiting its turn and choosing not to answer show nothing. An engine that does not stream shows its reply when it lands. Click the strip to stop one bot or all of them. The first decisions run three at a time. **Stop** in the composer works at any time and ends every call that is running.

How a bot decides: it gets its `SOUL.md`, your message, and what was already said, and answers yes or no in one line. Bots you mention skip this and answer. With Claude this is a bare one-turn call with no tools, settings or MCP servers, at low effort, on the same model and endpoint. Codex runs it at low reasoning effort with its usual setup. Other engines get the plain call. An answer that is not the expected line counts as a failure, never as a yes. A bot you did not call (no @, no message to everyone, not the author you quoted) that fails, while deciding or while replying, stays out of the conversation; Members shows **Engine error** next to it while the latest message has that failure as its last result. A bot you called that fails says so in the conversation.

## The chat

Messages read like a team chat: name, face and time, with runs by one author joined and a line for each day. Older messages saved before this version have no time and don't get one.

Hover a message (tap it on a phone) for **Reply**, **Thread**, **Add to board** and **Copy**.

- **Reply** quotes the message in one line. Click the quote to jump back to the original; the original shows **N replies**. Replying to a bot's message reaches that bot. An @ inside the quote counts for nothing.
- **Thread** opens the message in the side panel with its own replies and composer. Thread messages stay out of the main chat.
- **Add to board** keeps the message on the group's board.

Reading back up doesn't move when new messages arrive; **Latest** takes you down again.

## Side panel

The button beside **⋯** opens a column on the right (a sheet on a phone or narrow window). It stays open on large screens.

- **Members**: each bot's face, what it is for (from its `SOUL.md`), and **Typing** with **Stop** while it writes.
- **Threads**: every thread, newest first.
- **Board**: one board per group for points, todos, decisions and https links. Each item shows who added it and when, and jumps to the message it came from. You can tick todos and remove items. A bot can add items at the end of a reply; they are tied to that reply, and a stopped bot adds nothing. Bots see the newest 20 items.
- **Settings**: edit the group or dissolve it.

An empty group shows its members, how replies work, and two example messages that go into the composer without sending.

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

Tap the group's name for its members. The **⋯** menu has **Edit group**, to rename it or add and remove bots (at least two stay), and **Dissolve group**. Both are refused while a reply is running.

Dissolving removes the group from Bots and the sidebar. Its bots, your private chats with them, and the saved messages under `~/.rove/bot-groups/` stay.

## See also

- [Bots](BOTS.md): create the bots a group needs
- [Headless engines and endpoints](BOTS-ENGINES.md): which engine and quota each reply uses
