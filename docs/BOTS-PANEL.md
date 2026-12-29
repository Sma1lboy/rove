# The Bot panel

The **Bot** panel shows what a bot is doing, what it needs from you, and how it is set up. It is in Rove on the web and in the desktop app.

![Alfred's chat with a question card, and the Bot panel beside it: sessions it is working on, routines with switches, connectors, SOUL.md and MEMORY.md](assets/automation/bots-panel-open.png)

Open a bot from the **Bots** group at the top of the sidebar, then click **Bot** in its top bar.

| Section | What you can do |
|---|---|
| Needs you | Answer [open questions](BOTS-QUESTIONS.md) |
| Working on | Open the coding sessions this bot started |
| Routines | Switch its check-in and routines on or off |
| Context | See how full the conversation is |
| Connectors | [Choose who answers](BOTS-CONNECTORS.md) on Lark and WeChat |
| Soul and memory | Edit `SOUL.md` and `MEMORY.md` |

**New routine** asks for a name, what the bot should do and when. The routine delivers into this bot's chat.

## Edit SOUL.md and MEMORY.md

- **Pencil:** edit the file in place and press **Save**.
- **Sparkle:** describe the change in one line, and the bot updates the file itself.

Every open conversation of the bot learns what changed with its next message.

## In the sidebar

Each row shows the bot's face and one line: working, idle, how many things wait on you, or the last message of its chat. Drag a bot up or down to change the order. **Chat** in the top bar switches to the terminal.

## Sessions a bot starts

Sessions the bot or its workers start in the bot's home, or in a new folder, stay under the bot. Sessions in a workspace you already have appear in that workspace.

To keep one as its own workspace, right-click it (long-press on a phone) and choose **Move out to its own workspace**, or run:

```bash
rove api update --task-id ID --parent none
```

For a temporary comparison in an existing workspace, the bot can pass `--parent "$ROVE_TASK_ID"` to [`rove api add`](API-CREATE.md#create) to keep the sessions under itself. Bots keep small experiments in `work/` inside their own folder unless you name a place.

## See also

- [Faces](BOTS-FACES.md): what each expression means
- [Several conversations with one bot](BOTS-CONVERSATIONS.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
