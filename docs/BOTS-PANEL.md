# Web sidebar, faces, and Bot panel

In Rove on the web and desktop, bots sit in a **Bots** group at the top of the sidebar, open directly in Chat, and carry a **Bot** side panel for questions, connectors, and memory files.

![Web sidebar Bots group, Chat view with question card, and Bot panel with connector switches and SOUL.md actions](assets/automation/bots-panel.svg)

Each sidebar row shows the bot's face and one status line: working, idle, or how many questions are waiting on you. Click **Chat** in the top bar to switch to the plain-text terminal tab.

## Faces and custom avatars

A bot's face reacts to live state: idle, working, waiting on you, or done with unseen replies.

- The **Rove** bot always uses the orange-haired character.
- For any other bot, pick a hairstyle, hair color, and extras in the New bot dialog, or change them later by right-clicking the bot in the sidebar and choosing **Change look**.
- To use your own image, put `avatar/idle.svg` (or `.png`, `.webp`, `.gif`, `.jpg`, under 512 KB) in `~/.rove/bots/<id>/`. Rove animates it subtly across states, or uses `avatar/working.*`, `avatar/waiting.*`, and `avatar/done.*` when present. SVGs can carry their own CSS animations.

## Bot panel

Open the **Bot** panel on the right of a bot session to inspect and edit its setup:

| Section | What you can do |
| --- | --- |
| Needs you | Answer open questions (also shown above the Chat box) |
| Working on | Jump to coding sessions this bot started |
| Up next | Inspect routines that wake this bot |
| Connectors | Toggle Lark, WeChat, or GitHub for this bot |
| Soul and memory | Edit `SOUL.md` and `MEMORY.md` directly or by prompt |

## Per-bot connector switches

**Turning a connector off in the Bot panel is an instruction, not a credential lock.** The connector and its credentials remain active on your machine for everything else.

- Each connected Lark, WeChat, and GitHub card has a switch. Turning one off lists it in that bot's `AGENTS.md` and sends a silent notice to a running bot so it stops using that connector.
- The **WeChat** and **Lark** cards also show which bot answers that chat app: this bot, another bot, or none. Click that line to connect the chat app to this bot (it leaves the bot that had it), or click again to disconnect it. While no bot is connected, messages sent there are not handled and the sender is told so.

## Edit SOUL.md and MEMORY.md

- Click the **pencil** icon on `SOUL.md` or `MEMORY.md` to edit the file in place and **Save** it to disk.
- Click the **sparkle** icon next to it and describe the change in one line. Rove sends that line to the bot so the bot updates the file itself.

## See also

- [Bots overview](BOTS.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
- [WeChat](WEIXIN.md) and [Lark](LARK.md)
