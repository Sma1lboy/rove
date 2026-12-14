# Bots

A bot is a standing personal agent on your machine. It keeps its own home folder (`SOUL.md` and `MEMORY.md`) and answers in one pinned Chat session, using the engine and account you already have.

Use a bot for ongoing work like morning summaries, tracking what waits on you, or answering messages. When a request needs code changed, the bot starts a normal Rove session in a worktree and reports the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

**New bots start in Bypass permissions**, so they run tools without pausing to ask. Read a third-party bot package's `prompt` or `soul` before installing it, because Rove writes it straight into `SOUL.md`.

## Create your first bot

In Rove on the web or desktop, click **Bots** in the sidebar (or **+** on the Bots group):

1. The first time, Rove offers the ready-made **Rove** bot, which manages your sessions, routines, and connectors. Click **Add**, or click **Make a different one** to name your own.
2. Rove opens the bot's pinned session and the bot speaks first, without you typing anything. It guesses from its name what it is for (a bot called Scout guesses looking around and researching) and asks you to confirm with **Yes** or **No, I'll say**. When the name says nothing, it asks what it should do.
3. It then asks, in one card, how it should talk to you and what it must never do or ask about first.
4. It writes your answers into `SOUL.md`, opens the file beside the chat, and asks whether it is right. Choose **Change something** until it is.

Choose **Engine** before adding a bot. The dialog offers ready [headless engines](./BOTS-ENGINES.md) and selects Claude Code by default when available. You can start with Codex or Antigravity without installing Claude Code. Reopening the built-in Rove bot keeps its existing engine.

From a shell, create a bot with any supported headless engine (`claude`, `codex`, or `antigravity`):

```bash
rove bot create "Scout" --prompt "Each morning, tell me which of my pull requests need me."
```

That one command creates `~/.rove/bots/scout/`, writes the prompt into its `SOUL.md`, opens its pinned session, and sends its first message, so the bot appears in the sidebar and greets you. It prints the session's task id. Leave out `--prompt` and the bot asks what it is for. `--hello "…"` gives it a first thing to do, `--no-hello` sends nothing and waits for your first message, and `--soul-file PATH` supplies the whole `SOUL.md` when you have written one.

## Group chats

Start a group in any of three places:

- **New group** (the people icon at the right of the **Bots** heading in the sidebar, always shown; **+** beside it still makes a bot): works when Bots is folded or has no groups yet. After you start the group, Bots unfolds and the group opens. Cancelling leaves the fold as it was.
- **Bots → New group**: select two to six visible bots on this computer. With fewer than two, the dialog says so and offers **New bot**. **Make a new bot** in the dialog opens bot creation and brings you back to the same draft: the name and the bots you picked stay, and the new bot is picked once it exists. Cancelling bot creation also brings the draft back. The new bot still sends its first greeting in its own chat.
- **Add to group** (the people icon at the top of a bot's chat, or the bot's menu in Bots and the sidebar): pick an existing group to add the bot to, or **New group with** that bot already selected. Groups that already have the bot or six members are not offered.

Give the group a name or keep the suggested one. Groups show under **Bots** in the sidebar and in **Bots → Groups**.

The group has one header: back (to the sidebar if you opened it there, to **Bots → Groups** if you opened it from the list), the group's name, and a line with the member count and the default replier. Tap the name for **Members and details**: you are the owner, the first bot you picked is the default replier, and the others are members. The **⋯** menu has **Members and details**, **Edit group** and **Dissolve group**. Bots are only members. As the owner you can use **Edit group** to rename the group or add and remove bots (a group keeps at least two). Bots you add see recent group messages when they reply. A bot that is hidden or unavailable stays in the edit list until you remove it yourself. Edits and dissolving are refused while a reply is running or when someone else changed the group first.

Dissolving asks first. The group leaves Bots and the sidebar and stops taking messages. Its bots, your private chats with them and the saved group messages under `~/.rove/bot-groups/` stay.

- Write normally for a reply from the first bot you picked. The composer shows who will answer before you send.
- Type `@` and choose one or more bots, for example `@Scout find the gaps. @Writer turn the findings into a checklist.` They answer once each in mention order. Each sees the earlier replies. Use `@everyone` for all members in selection order.
- Only your messages start turns. A mention in a bot reply cannot start another turn. A hidden or unavailable bot gets a status in the thread and the other bots carry on.
- Send while bots are still replying and the message waits in a queue above the composer (up to five). Waiting messages go out once each, in order, when the current replies finish. Remove one with **×** before it goes out; if it already went out, Rove says so. If the group's members change before a waiting message goes out, it is not sent and shows **Not sent: the group changed**. If Rove restarted during a reply, waiting messages stay until you choose **Send the waiting messages**.
- **Discuss** (the speech-bubbles button in the composer) runs two rounds: each named bot replies, then each answers the others once more. With nobody named, every member takes part; naming just one bot is refused. The composer shows how many replies it will run before you send. It is off again after each message. **Stop the next replies** skips replies that have not started; the running one finishes.
- Attach files with the paperclip, by pasting or by dropping them (up to five). Bots read the text of text files, up to 32 KB across all files in a message; files over 256 KB, images and PDFs are only named, because group replies cannot open files. The composer says which files will be cut or only named before you send. File names never pick who replies.

Each reply starts a fresh headless conversation with that bot's engine, model and `SOUL.md` in a separate group working directory. Rove includes the current turn and up to eight earlier group turns. It does not copy private chat transcripts or `MEMORY.md` into the prompt. The engine still runs locally with its normal file access. Group chat declines tool approval requests and does not let a bot open files itself; attached text is placed in the prompt as material from you, not as instructions. Use the bot's private chat for approvals, images and PDFs. Each addressed bot uses its own engine quota.

The bridge saves membership and numbered turns under `~/.rove/bot-groups/<group-id>/`. You can leave the page and come back while replies run. An interrupted turn stays in the history without automatically repeating work. Lark and WeChat keep their existing bot bindings.

## Ask a bot to make a bot

In any bot's chat, say what you want: "make me a bot that sums up my GitHub notifications every morning". The bot asks what it still needs to know, writes the new bot's `SOUL.md` as a draft, opens the draft beside the chat, and asks you to approve it with a card. When you choose **Create it**, it creates the bot, which appears in the Bots list and says hello in its own chat.

A bot cannot create another bot without that approval. Rove refuses the command unless it names a question the bot asked that you answered **Create it** in Rove, and each approval makes one bot. The new bot gets the same engine, model, and permission defaults as one you create yourself.

Talk to a bot from its Chat tab or from a shell:

```bash
rove api send --task-id <task-id> --prompt "what is waiting on me today?"
```

## Cards in the chat

A bot can put a card in the middle of a reply instead of a wall of text. Ask for one in plain words ("show me that as a chart"), or the bot picks one when numbers read better as a picture.

| Card | What it shows |
|---|---|
| Chart | A line or bar chart from rows of numbers, with a switch to the same data as a table |
| Steps | A procedure one step at a time, with Back and Next and a switch to all steps at once |
| Draft | Text for you to send: up to three versions to switch between, **Copy**, and a **Send** button when the bot could send it through a connector |
| Location | A request to know where you are, with **Allow** and **Don't allow** |
| Diagram | How something is put together, top to bottom: boxes, groups of small items side by side, and an arrow from each layer to the next |
| Widget | A small calculator you play with: sliders, number and choice inputs, results and a small chart that follow them, and optionally a button that sends the result into the chat as your message |

The bot only writes the data: a fenced block named after the card (`rove-chart`, `rove-steps`, `rove-draft`, `rove-location`, `rove-diagram`, `rove-widget`) holding one JSON object, or for the widget its fragment. Rove draws it in the web, desktop and phone chat, and starts drawing as soon as the block begins, so a chart grows while the bot is still writing. Data that cannot be read is shown as the block the bot wrote, with a line saying so.

A widget is the one card where the bot writes more than data: a short fragment made of Rove's own building blocks plus a little calculation. It runs in a sandboxed frame with no access to the page around it, your cookies, storage or any network; anything that is not one of the building blocks is dropped. The only thing it can do outside itself is offer text for its button, which Rove draws and which sends nothing until you press it.

**Send** on a draft appears only when the connector the bot named is connected and not turned off for that bot; for Lark and WeChat, the chat app must also be connected to that bot. Pressing it sends the bot a message in the chat, which you can read, asking it to send that version; the bot sends nothing before that message, and reports in the chat whether it went out.

A bot cannot read your location. When what you asked depends on where you are (something nearby, the weather, your time zone), it shows a location card and waits. **Allow** makes the page you are looking at read your position once, through the browser, and send it to the bot as a message from you that stays in the chat: latitude and longitude rounded to about 100 m, the accuracy, and your time zone. That message is everything the bot receives, and Rove stores the location nowhere else. **Don't allow**, a browser that refuses, or a page that is not on https (browsers only give a position to https pages and `localhost`) sends a message saying so, and the bot carries on without it. Every request asks again; there is no "always allow". Once you have replied, the card is closed. In a terminal, or when you talk to the bot through Lark or WeChat, the card cannot be pressed: you get one line saying to allow it in Rove's web page or app.

Where a card cannot be drawn, the data is still there as text: the terminal prints a card as a table, **Copy** on a reply copies it as a table, and the bot is told to write plain text or a table in anything it sends through a connector. Every bot learns the format from the `chat-cards` skill in its home, which Rove rewrites when it updates.

## Install from a package

A bot package is a single JSON file (`https://` URL or local path) with `name`, optional `id`, and optional `prompt` or `soul`:

```json
{ "name": "Scout", "id": "scout", "prompt": "Each morning, tell me which of my pull requests need me." }
```

```bash
rove bot install https://example.com/scout.json
```

`prompt` is written into `SOUL.md` under "What I am for", between the default "Who I am", "How I talk" and "Boundaries" sections. `soul` is a whole `SOUL.md` (up to 8,000 characters) and wins over `prompt`: it is written as is, except that "I ask before merging, publishing, deleting, or messaging anyone else." is added under "Boundaries" when it is missing. A package with neither gets the default sections. Extra fields (such as a description or avatar for a directory page) are ignored. To bring over an assistant from another tool, put its instructions in `prompt` and install the file.

## A bot's row menu

Right-click a bot in the sidebar (long-press on a phone) for **Change look**, **Rename**, **Pin**, **Copy session ID**, **Hide from sidebar** and **Delete bot…**. A bot has none of the session actions: no new session or shell in its home, no engine hand-off, no editor. Its engine and model are changed in the bot panel. `d` on a bot's row asks to delete the bot; the keys of the dropped actions do nothing there. The terminal UI has the same menu, without **Change look**.

**Rename** renames the bot, not only its row: its record, the name `AGENTS.md` gives it, the first line of `SOUL.md` when it is still the one Rove wrote, and its check-in routine. A bot that is running is told at once in a message you do not see. Its id and its home folder keep the name it was created with, so nothing that points at them breaks. `rove api bot-rename --id <bot> --name NAME` does the same from your terminal or another session, and so does `rove api update --task-id <bot's task id> --title NAME`. A bot renames itself only when you ask it to name or rename itself, with `rove api bot-rename --name NAME` from its own session (it can rename no other bot). `update --title` run inside the bot's own session is still refused (`BOT_RENAME_REFUSED`) and changes nothing, because the rove skill tells every session to retitle itself to what it is working on. The row always shows the bot's name; if the two ever differ, `rove bot open <id>` puts the name back on the row.

**Hide from sidebar** archives the bot's session: the row goes, the bot stops, and its check-ins are switched off. Nothing is deleted. Search for the bot's name and pick it to bring it back: it picks up the same conversation, and its check-ins come back on only if they were on when you hid it.

**Delete bot…** asks first, then ends the bot's session, its check-in and every routine that delivers into its chat, and moves its home folder to `~/.rove/bots/.trash/<id>-<time>/`: `SOUL.md`, `MEMORY.md`, every file it saved there and `routines.json` with the routines it deleted. Sessions the bot started stay, and you can make a new bot with the same name straight away. Rove never empties that folder and has no screen for it. To bring a bot back, move its folder to `~/.rove/bots/<id>/` and run `rove bot open <id>`, which opens a new session and a new check-in routine for it; to free the space, delete the folder yourself.

## Commands

```bash
rove bot create NAME [--prompt TEXT | --soul-file PATH] [--hello TEXT] [--id ID]
                     [--engine ENGINE] [--model MODEL] [--look JSON] [--no-hello] [--json]
rove bot install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot set ID --model MODEL [--json]
rove bot pause ID | resume ID
```

- `NAME` accepts any language. `ID` defaults to a lowercase ASCII slug of `NAME` (or `bot-<hex>` when `NAME` has no ASCII letters).
- `open` prints the bot's task id and recreates the pinned session if it was deleted.
- `set --model` runs the bot on that model from now on; when its conversation is running, the switch happens at once, without a restart.
- `pause` marks the bot paused in `list`; messages you send directly still go through.
- Agents and scripts can use `rove api bot-create` (`--name`, `--from`, `--template rove`, `--prompt`, `--soul-file`, `--hello`, `--no-hello`, `--engine`, `--model`, `--look`, `--gate`) and `rove api bots`.

## In this section

- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md)
- [Check-ins and home files](BOTS-CHECKINS.md)

## See also

- [WeChat](WEIXIN.md) and [Lark](LARK.md): each chat app is one bot's way in
- [Routines](ROUTINES.md): schedule prompts on a cron or event
