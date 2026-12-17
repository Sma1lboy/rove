# Group chats

A group chat puts two to six of your bots in one thread. Use it to get several answers to one question, or to pass one bot's answer to the next.

![You ask a three-bot group a question without mentioning anyone: Scout decides to speak, Writer reads Scout's reply and speaks, Ledger decides it is not its field and stays quiet, and a message you send meanwhile waits in the queue](assets/automation/bots-groups.svg)

**Every bot spends its own engine quota.** A bot you call makes one full call. Every other bot makes a short call to decide whether to reply, and a full call only if it does. `@Scout` in a four-bot group costs four calls: Scout's reply and three decisions. "好的，那就这么办" costs none.

## Start a group

1. Click the people icon beside **Bots** in the sidebar (**New group**).
2. Pick two to six bots.
3. Name the group or keep the suggested name, then click **Start chat**.

To add one bot to a group, choose **Add to group** at the top of its chat or in its menu. **Make a new bot** in the dialog creates one and returns you to the same draft.

Groups show under **Bots** in the sidebar and in **Bots → Groups**. The second line of a group's row is the newest message there with who said it ("Ledger: budget cap is still open"), so two groups with the same bots can be told apart. Three dots at the end of the row mean a bot there is working on a reply, from the moment it starts (even while it only runs commands), never while bots are still deciding. A new group whose name is already taken gets a number: "Scout · Rivet 2".

Right-click a group in the sidebar (long-press on a phone), or use **⋯** on its row in **Bots → Groups**, for **Open**, **Edit group** and **Dissolve group**.

## Who replies

It works like a group chat with people. Whoever you **@** answers; the others chime in only when the topic is theirs.

- `@Scout` means Scout answers. It replies straight away, without deciding first. If Scout is unavailable, fails or you stop it, the chat says so. The @ needs no space around it: "@Scout查一下" and "问下@Scout" both count.
- Calling a bot by name at the start of the message works like an @: "Scout 你怎么看", "小文，帮我改改", "Scout and Rivet, can you check". A name in the middle of a sentence does not.
- `@everyone` (`@all`, `@所有人`, `@大家`) means every bot answers. So does greeting or asking the whole group in your own words: "大家好", "各位，明天几点开会？", "每个人都说说", "你们能帮忙吗？", "hi everyone", "All, …". A quote, a code span, a link, "all tests passed", "我跟大家说过了" or a thank-you does not count. "你们谁懂 k8s？" asks who knows, so only the bots it concerns answer.
- Bots that answer the same message write at the same time. Whoever's first words arrive first is shown first, and that order does not change afterwards. Say "你们好" ten times and every bot answers ten times; which one is on top depends on which engine was quicker that time.
- A greeting gets a greeting of a few words back, not the bot's name, role or a list of what it can do, and bots don't thank or agree with each other.
- Every other bot still reads the message and decides for itself. It joins only if the topic is close to its role, its current work or what was said before, and it has something new. It does not reply just to agree, add something general or be polite.
- With no **@** there is no default bot. Each one decides, all at once, and those who join start writing as soon as they have decided. If nobody claims a clear question, request, greeting or "anyone here?", the bot whose role fits best answers it; ties go round in turn. "好的", "收到", "ok", "那就这么办" or "不用回复" get no reply and no call. A question such as "这次不用回滚吗？" still gets an answer.
- A bot that joins on its own reads what has already landed. If that covers its point it says nothing and leaves no line.
- Bots do not keep answering each other. A bot is asked again only when a later reply names it, and at most once per message. An **@** in a bot's reply does not make another bot answer.
- A bot is never asked about its own reply, and only your messages start a conversation.

Bots that stay quiet leave no line in the chat. Errors, unavailable bots, a stopped bot, and the 24-call or 30-minute limit still show. Time spent waiting for you to answer a bot's question does not count toward that limit or a reply's own 10 minutes.

A reply appears in the chat as it is written, from its first words. Above the composer, a strip shows the faces of the bots typing right now (up to three, then **+N**). A bot counts as typing from the moment it starts its reply, including while it runs a command before writing anything, so it can always be stopped; deciding whether to answer shows nothing. An engine that does not stream shows its reply when it lands. The reply being written has its own stop button at its bottom right: it ends that bot only, and the others keep writing. Click the strip to stop one bot or all of them. The composer has no stop button, so you can keep typing and sending while bots write; what you had typed stays. A reply stopped part-way keeps the words already shown, marked **Stopped here**.

To cut in while bots are writing, start your message with a stop word: "等等", "停", "先别…", "不对", "算了", "stop", "wait", "hold on", "never mind". The replies stop and your message goes out next. Any other message waits its turn.

How a bot decides: it gets its `SOUL.md`, your message, and what was already said, and answers yes or no in one line. Bots you mention skip this and answer. The decision is a short, limited call (see [What a bot sees](#what-a-bot-sees)); with Claude it is one turn with no tools, settings, MCP servers or Claude memory, at low effort, on the same model and endpoint, and Codex runs it at low reasoning effort. An answer that is not the expected line counts as a failure, never as a yes. A failed decision, or a failed reply from a bot you did not call (no @, no message to everyone, not the author you quoted), gets no message of its own. If every decision failed and no bot replied or chose to stay quiet, one short line under your message names those bots for each cause: sign-in or API key refused, timed out, unreadable answer, or engine error, with what to try. Otherwise Members shows the cause next to the bot while the latest message has that failure as its last result. A bot you called that fails says so in the conversation, with the cause when it is known. Only the cause is kept, never the engine's error text.

## The chat

Messages read like a team chat: name, face and time, with runs by one author joined and a line for each day. Older messages saved before this version have no time and don't get one.

Hover a message (tap it on a phone, or Tab to it) for **Reply**, **Thread**, **Add to board**, **Hand off** and **Copy** at its bottom right. When the board has open items, the header shows how many are to do; click it to open the board.

- **Reply** quotes the message in one line. Click the quote to jump back to the original; the original shows **N replies**. Replying to a bot's message reaches that bot. An @ inside the quote counts for nothing.
- **Thread** opens the message in the side panel with its own replies and composer. Thread messages stay out of the main chat: a reply to a thread is written in the thread, and the typing strip shows above the thread's composer, not the main one.
- **Add to board** keeps the message on the group's board.
- **Hand off** sends that one message somewhere work is tracked: see [From talk to tracked work](#from-talk-to-tracked-work).

Reading back up doesn't move when new messages arrive; **Latest** takes you down again.

### Find an old message

The magnifier in the header (on a phone, **Search messages** in the group menu) searches this group: what you and the bots said in it, threads included. It does not look in other groups or in private chats, and it does not match a reply that failed, was stopped half way, or a bot's reason for staying quiet. Type a word, a number or a few words in any order; case does not matter, and Chinese is matched as written.

Results are listed newest first, each with who said it and when. Click one and the chat shows that message with the few messages around it, without loading everything in between; a thread reply opens its thread at that reply. **Back to where you were** returns to the place you were reading, and whatever you had typed is still in the box. Sending a message also returns you to the newest one. A board item's source and a quoted reply open old messages the same way.

A long history is read in steps. When the list ends with "Checked back to" a date, earlier messages have not been looked at yet: **Search earlier** continues from there. "No message contains" is only said when every message was checked. If the connection drops the panel says the search did not finish and offers **Try again**, and if part of the history cannot be read it says how many parts were skipped. What is already listed stays usable in both cases.

## From talk to tracked work

Three things are kept apart: what was **said in the group**, what is **on this group's board**, and what was **handed to a workspace's Kanban or to a session**. Only you move something from one to the next.

**A bot suggests, you decide.** When you ask a bot for tasks or a plan ("mock几个任务"), its list shows under its reply as a suggestion with a tick box per line. Nothing is on the board yet.

- **Add N to the board** adds the ticked lines, under the bot's name, tied to that reply. **Not now** closes the suggestion.
- A board holds 100 items. When fewer places are left than you ticked, the suggestion says how many will fit before you press. Afterwards the message says how many were added, how many were already there and how many did not fit. The lines that did not fit stay on the suggestion, so you can remove something from the board and add them. Lines you unticked are dropped.
- Telling a bot to write on the board ("把这三项记到白板") writes at once, without a suggestion. When the board has fewer places than lines, the reply counts only the lines that were written, whatever the bot's own sentence says, and the rest stay under the reply as a suggestion marked as not fitting: make room and add them. Asking again, or two bots writing the same lines at once, adds nothing twice.
- Saying yes in your next message does the same as the button ("放呗", "加上吧", "可以", "go ahead"), and no bot is asked again. This works only when that suggestion is the one thing your yes can mean: it is the only open suggestion in the message before yours, and no other bot spoke after it. Replying to the suggestion's message with a yes always means that one.
- When two bots each suggested a list, or another bot spoke after the suggestion, a yes adds nothing and a line under your message asks you to choose on the suggestion.
- "好的", "收到", "ok" and the like acknowledge; they are not a yes. Replying to the suggestion with "收到", "知道了" or "谢谢" only says you read it, and adds nothing either. A refusal ("先不用了", "先别记到白板") closes the suggestion. Talking about something else leaves it open with its buttons, and a later yes no longer reaches it.

**Hand off** is on every message and every open board item. It opens a dialog that shows everything that will be sent, word for word, as your computer will send it: the message or item, and one line saying which group it came from and who said it. Nothing else goes: not the rest of the conversation, not other board items, not any private chat. You cannot send before that text is shown.

- **Kanban card** adds one card to the backlog of the workspace you pick, with a title you can edit. Nothing starts running. It needs the Kanban mod; without it the dialog says so and offers a session instead.
- **A session** sends the text to the session you pick as a message from you, and that session starts working on it. The group's own bots are listed first.
- Afterwards the message or board item shows **Handed to …**. The card and the message both say which group and who said it.
- Handing the same message or item to the same place again creates nothing and tells you where it already went. If it fails, the dialog stays open with the reason and nothing is recorded.
- Under the picker, **Goes to** names the one place it will reach: a workspace's full path, or a session's name, workspace, branch and the end of its id. Two workspaces with the same folder name are listed with their parent folder, and two sessions with the same name with their workspace and branch.
- What you picked stays picked when the list changes. If that workspace or session goes away while the dialog is open, the dialog says so, asks you to choose again and sends nothing; it never moves to the next one in the list.
- Your computer sends only the text the dialog showed. If that text changed in between (the group was renamed, the board item was edited), nothing is sent and the dialog shows the new text to read first.
- On a phone the group panel steps aside while the dialog is open and comes back when it closes, at the board item or thread you started from.

**Following up.** Click **Handed to …** on a message, a thread reply or a board item, today or next week, and a small card says where it went and how that place stands now.

- **Sent to** is the one target: the workspace's full path and the card number, or the session's name, branch and the end of its id. Two workspaces with the same folder name, both with a card #1, or two sessions with the same name, read differently here.
- **Right now** is read when you click, from that one workspace or session: the card's column (and what the session started from it is doing), or whether the session is working, waiting on you or quiet. If the card was renamed since, the card says its new title. Nothing is read when you only open the group.
- Delivered is not done. The card gives the time it was delivered and, separately, the state the target shows now. Looking sends nothing, creates nothing and starts no session, and nothing the session wrote is copied into the group.
- When the card was deleted, the workspace is no longer in Rove, the Kanban mod was removed, or the session was archived or deleted, the card says which, and the open button is off.
- **Open the card** switches the Kanban page to that workspace and opens that card. **Open the session** opens that session. Either way a notice offers **Back to** the group for twenty seconds; it returns to the message (inside its thread when it was a thread reply) or the board item you started from.

Bots cannot hand anything off, cannot add to the board without your yes, and text someone pastes into the group never starts work by itself.

A group you have opened before shows its latest messages at once when you come back to it or reload, from a copy your browser keeps for the six most recent groups. Rove then checks with your computer. If you press Send before that check is back, the message waits for it; if the members turn out to have changed, nothing is sent, your draft stays, and the composer tells you to look at who is here first. Dissolving a group deletes its copy.

## Group info

The button beside **⋯** opens a column on the right (a sheet on a phone or narrow window; there it is **⋯ → Group info**). It is closed until you open it, and it is one list, top to bottom:

- **Members**: you, marked **Owner**, with your own face, then each bot's face and what it is for (from its `SOUL.md`). Click a bot to put `@name` in the composer; the icon on the right opens your private chat with it. While a bot writes its row says **Typing** and has **Stop**.
- **Your avatar**: the pencil on your row, or your face on any message you sent, opens the same hair, colour and extras picker bots have. It is saved on this machine's Rove, so every browser and phone connected to it shows it. **Use the default** brings the starting face back.
- **Board**: one board per group for todos, decisions, points and https links. **+** adds one. Each item shows who added it and when, and jumps to the message it came from. You can tick todos and remove items; finished todos fold under **Done**. A bot writes on the board only when your message plainly asks for it ("记到白板上", "记一下", "add a todo", "note it down"). A question about the board ("白板上有什么？") or telling it not to ("先别记到白板", "don't put this on the board") is not asking. Otherwise a bot can only suggest; see below. The same open item is never written twice. What a bot adds is tied to that reply (**+N on the board** under it jumps to those items), and a stopped bot adds nothing. Bots see the newest 20 items.
- **Threads**: every thread, newest first. The section is hidden until there is one.
- **Group**: how replies work, **Edit group** and **Dissolve group**.

In the chat each bot's name has its own colour, the same one as in **Members**.

An empty group shows its members, how replies work, and two example messages that go into the composer without sending.

## While bots are replying

- Send again and the message waits above the box you sent it from, up to five for the group. Waiting messages go out in order. Remove one with **×**.
- A message sent from a thread waits above that thread's box, not the main one. Each box lists only its own and says how many more are unsent elsewhere.
- **Edit** (the pencil) takes a waiting message back into the box it came from, with its files and the message it replied to. It leaves the queue, so sending it again puts it last. Send or clear what you are writing first; otherwise nothing changes. One edit runs at a time. Anything you type while it is coming back is kept under it.
- If a message was already sent by the time you edit or remove it, Rove says so. If the request itself failed, Rove says the message is still waiting.
- If the group's members change first, a waiting message shows **Not sent** and is never sent on its own. Edit it to send it to the current members, or remove it.
- If Rove restarted during a conversation, waiting messages stay until you choose **Send the waiting messages in order**.

## Attach files

Add up to five files per message with the paperclip, by pasting, or by dropping them. Bots read text files, up to 32 KB across the message. Images, PDFs, and files over 256 KB are passed by name only. The composer tells you which before you send.

## What a bot sees

A group reply is a fresh conversation with that bot's engine, model, and `SOUL.md`. It gets your message and the group's earlier messages: up to 60 of them or 48 KB, whichever is less, with replies older than the last four messages cut to their first 1,200 characters. It does not get your private chats with the bot or other groups.

A reply works like the bot's private chat: the same engine, the same tools, skills and MCP servers, and the same permission mode. If you set the bot to ask before acting, it asks you here; if its private chat skips approvals (a new bot's default), so does its group reply. It gets its own `AGENTS.md`, `SOUL.md` and `MEMORY.md` copied into its folder, works in a folder of its own for each group thread (under `~/.rove/bot-groups/<group>/<bot>/`), and starts a Rove session for work on a repository instead of editing it from there. A session it starts this way is listed under the bot and remembers which group and message it came from; its reports are not posted back to the group yet.

When a bot needs your approval or asks you something, the card shows under its line in the group. Allow continues, Deny tells the bot no, and nothing happens until you answer. A bot that stops after your Deny says you declined a step, not that its engine failed. With Codex, a bot set to ask first asks before every write and command in the group, including inside its own folder. Only you can answer, from Rove: another bot's message, a quote or an attached file that says it approves something approves nothing. **Stop** on a bot's line, or a stop word, ends that bot's reply at any point, while it waits for you too, together with any command its engine started; a session it already started keeps running as a session of its own.

The decision whether to speak stays limited, in the engine's adapter:

- **Claude and Magpie** decide with no tools. The call loads none of your Claude settings, MCP servers or Claude's own memory of the folder it runs in.
- **Codex** decides in a read-only sandbox with no network, approvals set to never, the shell, web search, apps, plugins, memories and image generation off, and every MCP server in your Codex config turned off; if Rove cannot read that config, the call does not start.
- **Antigravity and other ACP agents** decide in their default, ask-first mode, and every permission request is cancelled without asking you. A call does not start if the agent cannot confirm that mode. Anything the agent does without asking is not blocked: Antigravity 1.5.31 reads files without asking.

Lark and WeChat still reach one bot, not a group.

## Edit or dissolve

The **⋯** menu, **Group info** and the right-click menu on the group's sidebar row all have **Edit group**, to rename it or add and remove bots (at least two stay), and **Dissolve group**. Both are refused while a reply is running.

Dissolving removes the group from Bots and the sidebar. Its bots, your private chats with them, and the saved messages under `~/.rove/bot-groups/` stay.

## See also

- [Bots](BOTS.md): create the bots a group needs
- [Headless engines and endpoints](BOTS-ENGINES.md): which engine and quota each reply uses
