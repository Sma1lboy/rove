# Web sidebar, faces, and Bot panel

In Rove on the web and desktop, bots sit in a **Bots** group at the top of the sidebar, open directly in Chat, and carry a **Bot** side panel for questions, connectors, and memory files.

![Web sidebar Bots group, Chat view with question card, and Bot panel with connector switches and SOUL.md actions](assets/automation/bots-panel.svg)

Each sidebar row shows the bot's face and one status line: working, idle, or how many things are waiting on you: questions from the bot or its workers, and workers stuck on a permission prompt or an error. Under its name is the last visible message in its chat, yours or its own, including a message a connector forwarded to it. Check-ins, tool steps and a `[quiet]` reply leave that line as it was, and it stays across reloads and Rove restarts. After `/clear` or an engine switch it starts empty. The Bot panel's **Needs you** shows the same count. Click **Chat** in the top bar to switch to the plain-text terminal tab.

Bots keep the order you give them: drag a bot up or down on a computer and it stays there after a reload, whatever the sidebar's sort and however busy the bots are. Bots show no pin mark. On a computer the new-group button next to **+** shows when you point at or tab to the Bots heading; on a phone it is always there.

## Sessions a bot starts

A bot keeps small experiments in `work/` inside its own folder unless you name a place. Sessions the bot or its workers start anywhere in that bot's home stay under the bot, even if a session there already has its own sidebar row or a worker passes `--no-parent`. Replies still go to the session that started the worker.

Outside the bot's home, new folders stay under the bot by default. Sessions in an existing workspace appear there. For a temporary comparison in an existing workspace, the bot or its worker can pass `--parent "$ROVE_TASK_ID"` to [`rove api add`](./API-CREATE.md#create) to keep the sessions under the bot.

To keep one, right-click it (long-press on a phone) and choose **Move out to its own workspace**, or run `rove api update --task-id ID --parent none`. Sessions started before this rule stay where they are.

## Faces and custom avatars

A bot's face is a plush character that acts out what the bot is doing: idle, working (dots over its head), waiting on you (wide eyes and a question mark), done with a reply you have not read (a blue dot), failed (a red warning mark) or asleep. It falls asleep after 30 idle minutes, or while it is paused until its usage limit resets, and wakes when it starts working.

- The **Rove** bot is always the orange character Nexo.
- Every other bot gets a face when it is made, one your other bots do not wear where possible. The New bot dialog starts with one picked; there you can choose a shape and a color, and the expression comes with them. When a bot makes a bot for you, it picks ones that fit the name and job; the card that asks for your approval shows it, and **Change look** on the card changes it before you approve. Change a face later by right-clicking the bot in the sidebar and choosing **Change look**. Select the rainbow swatch to choose a custom color.
- For example, `rove api bot-create --name Fern --look '{"shape":"droplet","color":"#2fbfa0"}'` gives Fern a teal droplet. `rove api bot-look` lists every part and what each bot wears; `rove api bot-look --id fern --look JSON` changes a face, and an open Rove page shows it after a reload. A part that does not exist is refused with the list of the ones that do.
- A look saved before the plush faces (`hair`, `color`, `acc`) still works: the color stays, each hairstyle became one shape, and extras are no longer drawn.
- The plush faces are [Bloub](https://github.com/meowsora/bloub) (MIT).
- Your own character is welcome, in any style; it need not look like the plush ones. Put `avatar/idle.svg` (or `.png`, `.webp`, `.gif`, `.jpg`, under 512 KB) in `~/.rove/bots/<id>/`. One image is enough: Rove animates it subtly across states. To draw a state yourself, add `avatar/working.*`, `waiting.*`, `done.*`, `failed.*` or `asleep.*`. SVGs can carry their own CSS animations.

## Bot panel

Open the **Bot** panel on the right of a bot session to inspect and edit its setup:

| Section | What you can do |
| --- | --- |
| Needs you | Answer open questions (also shown above the Chat box). When the bot asks several at once, the card in Chat has a tab for each: answered ones are ticked, and you can go back to any of them until the last one is answered. You can also type your answer in the Chat box instead of picking: the bot takes your message as the answer, the question closes, and it asks again only if your message did not answer it. If a different question came up while you were writing, the first press sends nothing: your words stay in the box with a line saying so, and pressing again sends them to the question you see now. An approval is different: typing never allows anything, and the request stays here until you choose |
| Working on | Jump to coding sessions this bot started |
| Routines | The bot's check-in and every routine that delivers into its chat, each with its next run and an on/off switch. The list follows changes the bot makes in chat. **New routine** asks for a name, what the bot should do and when; the routine delivers into this bot's chat |
| Connectors | Pick this bot to answer on Lark or WeChat; allow or stop its use of GitHub |
| Soul and memory | Edit `SOUL.md` and `MEMORY.md` directly or by prompt |

### What Chat keeps of each question

While a question is open, its line in Chat reads **Question · waiting for your answer**, and the Chat box says you can pick above or type. A command that needs your approval reads **not run yet, waiting for your approval** until you choose. Afterwards the line says what happened:

| The line reads | What happened |
|---|---|
| **Your answer** and the option | You picked it. With several questions, every pick is listed |
| **Question** … **answered in your own words, below** | You typed instead; your message is the next one |
| **Your answer**, the picks, **the rest in your own words, below** | You picked some and typed the rest |
| **Question** … **kept open for later** | A message arrived before you answered. The question waits under **Needs you**, and your later answer shows as **Your answer** |
| **Question** … **skipped** | You closed the card without answering |
| **Question** … **ended without an answer**, or **no answer recorded** | The session stopped while it waited. Ask again if you still need it |
| a command … **not run, held for your decision** | You sent a message instead of choosing; it did not run |
| a command … **denied** | You chose **Deny** |

Open a line to see every question with its answer. Hover it for the engine's own tool name.

### Messages sent while the bot is working

A message you send while a bot is working waits above the Chat box. The bot's own process keeps that waiting list: every device you open the chat on shows the same messages, in the same order, with the same attachments, within a second or two. Taking a waiting message back into the box to edit it, removing it, or sending it now acts on the bot's list, so every device sees the change. Once the bot takes a message, it moves from that list into the chat and stays there. Only one device can take an action on the same message; the other says it is already going in or no longer waiting. A draft you have not sent is yours alone and stays on that device.


## Per-bot connector switches

The switch on a card means one thing per connector.

- **WeChat** and **Lark** each belong to one bot, so the switch is on only in the panel of the bot that answers there. In any other bot's panel it is off, and the line under the name says where messages go (**Goes to Alfred**) or that no bot answers yet. Turn it on and this bot answers there from now on. If another bot has it, Rove first asks **Move Lark to …?**, naming the bot that stops getting those messages; Cancel leaves everything as it was. Turn it off in the bot that has it and Rove asks before leaving the chat app with no bot: messages sent there are not handled, the sender is told so and you get one notice, until you turn it on for a bot. Taking a chat app no bot has needs no question. Afterwards Rove says where the chat app goes now. If it was changed somewhere else since you opened the panel, nothing is done and you are told who has it; if Rove cannot read the result back, it says it could not confirm instead of saying nothing changed. **Connectors → Lark → Answered by** and **Connectors → WeChat → Answered by** ask the same questions.
- **GitHub** is not tied to one bot. Its switch says whether this bot may use GitHub, so it can be on for several bots at once. Turning it off is an instruction, not a credential lock: it lists GitHub in that bot's `AGENTS.md` and sends a silent notice to a running bot so it stops using it. The account stays signed in on your machine for everything else.

## Edit SOUL.md and MEMORY.md

- Click the **pencil** icon on `SOUL.md` or `MEMORY.md` to edit the file in place and **Save** it to disk. Every open conversation of the bot learns what changed with its next message, so its next reply follows it.
- Click the **sparkle** icon next to it and describe the change in one line. Rove sends that line to the bot so the bot updates the file itself.

## See also

- [Bots overview](BOTS.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
- [WeChat](WEIXIN.md) and [Lark](LARK.md)
