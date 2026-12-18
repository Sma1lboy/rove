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

A Claude bot keeps one conversation per group. It is hidden from the sidebar, separate from your private chat with the bot, and keeps going when Rove restarts. When it is woken it gets only the group messages it has not seen yet. While it works, the public messages others post in that group are appended, marked as group messages, to the next result of one of its tools that succeeds and can carry text (a failed tool or a subagent's tool adds nothing); that does not wake it, ask it to reply, or count as calling it. It talks to the group only through a `chat` tool. Each call posts one whole message with its own time and quote, so a job can produce a "got it", a progress note and a "done". Its files, commands and anything it writes outside `chat` stay out of the group. To see them, click **See work** next to its name in the member list; that pane also has **Stop**. Its name in the member list shows **Working…** with a green dot from the moment it is woken until it finishes. **Ada is typing** shows only while a `chat` message is being written. If you named it and it posted nothing, it is reminded once; if it still says nothing, its line says it did not reply. A message from one bot that @-names another wakes that one too, at most five times per message of yours. If it only mentions another bot by name, that bot first makes the same short decision it makes for your messages, with no tools, and starts working only if it has something to add; a bot that is busy reads the message with its next tool result instead. Both count toward the five. Its `MEMORY.md`, `memory/` and `SOUL.md` are shared with its private chat. It changes `SOUL.md` only when you ask. It follows the permission mode of its private chat, including a change you make while the group conversation is open. Other engines, and replies inside a thread, still work as described below.

## What a Claude bot can do in a group

From its group conversation a bot runs these commands. Rove checks which group and bot the command really comes from, by the running session, not by its flags or environment. A bot that was removed, or whose group was dissolved, gets `NOT_IN_GROUP` or `GROUP_GONE`, and a bot's private chat is never treated as a group.

| Command | What it does |
| --- | --- |
| `rove api group-info` | The group's name, members and the bot's own place in it |
| `rove api group-history`, `group-search --query` | Earlier public messages, threads included. Decisions, status lines and work outside `chat` are not in it |
| `rove api group-call --member <name>` | Asks another bot to join in. It shares the five-wakes-per-message limit with @names; past it, nobody is woken and the command says so |
| `rove api group-board`, `group-board-add`, `group-board-done` | Reads and writes the [group board](BOTS-GROUPS-BOARD.md), signed with the bot's name |
| `rove api add` | Starts a separate worktree session. It is recorded as coming from this group |
| `rove api group-tasks` | Lists the sessions this group started, with their status and last report. Rove does not post the reports in the group; the bot tells you itself |
| `rove api memory`, `memory-add`, `memory-save --expect` | Reads and writes `MEMORY.md` or `memory/<topic>.md`; see below |

To post a file or image, the bot saves it in its group folder and attaches it to a `chat` message. Rule files, hidden files and anything outside that folder are refused.

Adding or removing members, renaming and dissolving stay yours: a bot can only suggest them.

### Memory shared with the private chat

`memory-add` appends a line and skips one already there. `memory-save` replaces the file only if it is still the version the bot read; otherwise the file is left alone, the bot's text is kept under `memory/conflicts/`, and the bot is told to read again and merge. Saves from the Bot panel take the same lock. A shell command that writes the file directly skips this lock.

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
