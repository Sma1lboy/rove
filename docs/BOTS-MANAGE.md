# Rename, hide, or delete a bot

Right-click a bot in the sidebar (long-press on a phone), or open **⋯** on its row on the **Bots** page, to rename it, put it away for a while, or delete it.

![A table of what Rename, Hide from sidebar and Delete bot each do to the sidebar row, the conversation, the check-ins and the home folder: rename keeps everything under a new name, hide keeps everything but stops the bot, delete ends the session and moves the home folder to the trash](assets/automation/bots-manage.svg)

**Delete bot… ends the bot's session, its other conversations, its check-in, and every routine that delivers into its chat.** Its home folder is moved to a trash folder, not erased, so you can bring the bot back.

## The row menu

The menu has **New conversation**, **Change look** (not on Rove), **Add to group**, **Save as role…** (keeps the bot's purpose text for [starting other bots](BOTS.md#reuse-a-purpose-as-your-own-role); not on Rove), **Rename**, **Pin**, **Copy session ID**, **Hide from sidebar**, and **Delete bot…**. In the terminal UI the menu is the same without **Change look**, **Add to group**, and **Save as role…**, and `d` on a bot's row asks to delete it.

A bot has no session actions: no new session or shell in its home, no engine hand-off, no editor. Change its engine and model from the **Engine and model** chip in Chat ([Headless engines and endpoints](BOTS-ENGINES.md#switch-engine-model-or-reset-chat)).

## Several conversations with one bot

**New conversation** in the row menu, or the button at the top of the bot's chat, opens another chat with the same bot. Nothing is created until you send the first message. It lists under the bot with the bot's face, and it has its own title, status and unread mark.

- **Shared:** `SOUL.md`, `MEMORY.md`, the face, connectors, and the default engine and model. When memory, personality or the name changes in one conversation, or you edit the files yourself, the other open ones learn exactly what changed with their next message. A small **Memory updated** or **Personality updated** line under that message opens to show it; the bot does not talk about it. `memory/open.md`, the list of unfinished things, is left out: only the main chat uses it.
- **Separate:** the messages and the context. Conversations run at the same time, and one can use another engine or model.
- **Main chat only:** check-ins, reminders of unfinished things, messages from connectors and routines.

Turn on **Bring the main points of the main chat** to hand them over with your first message. Rename, pin, archive or remove a conversation from its own row. A bot opens one itself when a topic is long, unrelated or should go on beside the chat.

```bash
rove api bot-chat --id scout --title "Release plan" --prompt "Let's plan the next release here."
```

## Rename

**Rename** changes the bot's name everywhere it shows: its row, its check-in routine, and the first line of `SOUL.md` when Rove wrote that line. The bot's id and home folder keep the original name, so paths that point at them keep working.

From a shell:

```bash
rove api bot-rename --id scout --name "Pathfinder"
```

A bot renames itself only when you ask it to. `rove api update --title` run inside a bot's own session is refused with `BOT_RENAME_REFUSED`. If the row and the name ever differ, `rove bot open scout` puts the name back on the row.

## Description

Every bot has one line, at most 60 characters, that says what it does or is busy with. `rove bot list` shows it beside the bot's name, and `rove api bots` returns it.

- **Automatic.** A new bot starts with the first sentence of what its `SOUL.md` says it is for. When you give it a job, or its work clearly changes, the bot rewrites the line itself, in the same turn.
- **Yours.** Write the line with `rove bot set`, and the bot no longer replaces it. Set an empty one to let the bot write it again.

```bash
rove bot set scout --description "Watches the iOS release"
rove bot set scout --description ""
rove api bot-describe --id scout --text "Watches the iOS release"
rove api bots                    # description, descriptionSource, state, lastActiveAt
```

Scripts and other tools can read this line, so keep keys, account names and private details out of it.

## Change look from a shell

```bash
rove api bot-look                                   # every part, and what each bot wears
rove api bot-look --id scout --look '{"shape":"cloud","color":"#3ecf8e"}'
```

The new look replaces the old one whole. See [Faces and custom avatars](BOTS-PANEL.md#faces-and-custom-avatars).

## After an update

Rove compares the code that runs the bot with the code in the update. Moving the installation or changing only the version number leaves the bot running. The first update from a version that did not record a code fingerprint replaces that older host once. The `rove` command available to a running bot follows the current installation.

Bots that need an update close one at a time, then resume the same conversation. Rove waits while a bot is working, waiting for an answer, holding a terminal draft or queued follow-up, or running its own command or timer. A message sent during the switch waits for the new engine. If the conversation cannot reopen, it stays saved for the next attempt. Look in `~/.rove/daemon.log` for the error and in `rove api inspect` under `sessionExits` for the reason the old process ended.

## Hide

**Hide from sidebar** archives the bot's session and its conversations. The row goes, the bot stops, and its check-ins switch off. Nothing is deleted.

To bring it back, open **Bots**, choose **Hidden** and click **Show in sidebar**, or search for the bot's name and pick it. It continues the same conversation, and its check-ins come back on if they were on when you hid it.

## Delete

**Delete bot…** asks first. It then moves the home folder to `~/.rove/bots/.trash/<id>-<time>/`, with `SOUL.md`, `MEMORY.md`, every file the bot saved, and its routines in `routines.json`.

Sessions the bot started stay. You can make a new bot with the same name straight away. Rove never empties the trash folder and has no screen for it.

To restore a bot, move its folder back and open it:

```bash
mv ~/.rove/bots/.trash/scout-<time> ~/.rove/bots/scout
rove bot open scout
```

That opens a new session and a new check-in routine. To free the space, delete the folder yourself.

## See also

- [Bots](BOTS.md)
- [Check-ins and home files](BOTS-CHECKINS.md): what lives in the home folder
