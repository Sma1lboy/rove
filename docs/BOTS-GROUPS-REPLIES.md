# Who replies in a group

In a [group chat](BOTS-GROUPS.md), the bot you **@** always answers. Every other bot reads your message and joins only when the topic is its own.

![Four messages sent to a group of Scout, Writer and Ledger: an @Scout message gets Scout's reply and two short decisions, @everyone gets three replies, a question with no @ gets three decisions and one reply from Ledger, and "ok" costs no call at all](assets/automation/bots-group-replies.svg)

**Each decision and each reply is a call on that bot's engine quota.** One message can use at most 24 calls or 30 minutes, and one reply at most 10 minutes. Time spent waiting for you to answer a bot's question does not count.

## Call one bot, everyone, or nobody

| You write | Who answers |
| --- | --- |
| `@Scout`, or "Scout, …" at the start | Scout, without deciding first |
| `@everyone`, `@all`, `@所有人`, `@大家` | Every bot |
| "大家好", "hi everyone", "每个人都说说" | Every bot |
| A question or request with no @ | Each bot decides; those it concerns answer |
| "好的", "收到", "ok", "不用回复" | Nobody; no call is made |

- A name in the middle of a sentence is not a call. Neither is an @ inside a message you quote with **Reply**.
- If no bot claims a clear question, the bot whose role fits best answers it.
- A bot that joins on its own reads the replies already there, and says nothing if they cover its point.
- Bots do not keep answering each other. A bot is asked again only when a later reply names it, and at most once per message.
- A bot that stays quiet leaves no line in the chat.

## Stop a reply

A reply appears as it is written. A strip above the composer shows the faces of the bots typing right now.

- The stop button on a reply ends that bot only.
- Click the strip to stop one bot or all of them.
- Start your message with a stop word to stop every reply and send yours next: "stop", "wait", "hold on", "never mind", "等等", "停", "不对", "算了".

A stopped reply keeps the words already shown, marked **Stopped here**.

## Send while bots are replying

A message you send meanwhile waits above the box you sent it from, up to five for the group. Waiting messages go out in order.

- **×** removes a waiting message. The pencil takes it back into the box, with its files.
- If the group's members change first, it shows **Not sent**. Edit it to send it, or remove it.
- After Rove restarts, waiting messages stay until you choose **Send the waiting messages in order**.

## What a bot sees

A Claude bot keeps one conversation per group. It is hidden from the sidebar, separate from your private chat with the bot, and keeps going when Rove restarts. When it is woken it gets only the group messages it has not seen yet. It talks to the group only through a `chat` tool. Each call posts one whole message with its own time and quote, so a job can produce a "got it", a progress note and a "done". Its files, commands and anything it writes outside `chat` stay out of the group. To see them, click **See work** next to its name in the member list; that pane also has **Stop**. Its name in the member list shows **Working…** with a green dot from the moment it is woken until it finishes. **Ada is typing** shows only while a `chat` message is being written. If you named it and it posted nothing, it is reminded once; if it still says nothing, its line says it did not reply. A message from one bot that names another wakes that one too, at most five times per message of yours. Its `MEMORY.md` and `SOUL.md` are shared with its private chat: in a group it can change them with Edit, which refuses when the file changed since it read it, but not overwrite them with Write. It follows the permission mode of its private chat, including a change you make while the group conversation is open. Other engines, and replies inside a thread, still work as described below.

A group reply from any other engine is a fresh conversation with that bot's engine, model, and `SOUL.md`.

| It gets | Limit |
| --- | --- |
| Your message and its text files | 32 KB of files |
| The group's earlier messages | 60 messages or 48 KB |
| Your private chats and other groups | Never |

A reply uses the same tools, skills, MCP servers and permission mode as the bot's private chat. A bot set to ask before acting asks in the group: the card shows under its line, and only you can answer it. For work on a repository the bot starts a Rove session, which is listed under the bot.

Deciding whether to speak is a smaller call. Claude and Magpie decide with no tools, and Codex decides in a read-only sandbox with no network. Antigravity decides in ask-first mode with every request cancelled, but Antigravity 1.5.31 reads files without asking.

## When a bot fails

- A bot you called says so in the chat, with the cause when it is known.
- A bot you did not call leaves no message. **Group info → Members** shows the cause beside it.
- If every decision failed, one line under your message names the bots, the cause and what to try.

Lark and WeChat still reach one bot, not a group.

## See also

- [Board and hand-off](BOTS-GROUPS-BOARD.md): turn a reply into tracked work
- [Headless engines and endpoints](BOTS-ENGINES.md): permission modes for each engine
