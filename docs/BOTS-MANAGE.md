# Rename, hide, or delete a bot

Right-click a bot in the sidebar (long-press on a phone), or open **⋯** on its row on the **Bots** page, to rename it, put it away for a while, or delete it.

![A table of what Rename, Hide from sidebar and Delete bot each do to the sidebar row, the conversation, the check-ins and the home folder: rename keeps everything under a new name, hide keeps everything but stops the bot, delete ends the session and moves the home folder to the trash](assets/automation/bots-manage.svg)

**Delete bot… ends the bot's session, its other conversations, its check-in, and every routine that delivers into its chat.** Its home folder is moved to a trash folder, not erased, so you can bring the bot back.

## The row menu

The same menu opens a [new conversation](BOTS-CONVERSATIONS.md), [changes the look](BOTS-FACES.md), adds the bot to a [group](BOTS-GROUPS.md), pins it, and keeps its purpose as [a role for other bots](BOTS.md#reuse-a-purpose-as-your-own-role). In the terminal UI, `d` on a bot's row asks to delete it.

A bot has no session actions such as a new shell or an engine hand-off. Change its engine and model from the engine button in its message box ([Headless engines and endpoints](BOTS-ENGINES.md#switch-engine-model-or-reset-chat)).

## Rename

**Rename** changes the bot's name everywhere it shows: its row, its check-in routine, and the first line of `SOUL.md` when Rove wrote that line. The bot's id and home folder keep the original name, so paths that point at them keep working.

From a shell:

```bash
rove api bot-rename --id scout --name "Pathfinder"
```

A bot renames itself only when you ask it to. `rove api update --title` run inside a bot's own session is refused with `BOT_RENAME_REFUSED`. If the row and the name ever differ, `rove bot open scout` puts the name back on the row.

## Description

Every bot has one line, at most 60 characters, that says what it does. `rove bot list` shows it beside the name.

- **Automatic.** A new bot starts with the first sentence of what its `SOUL.md` says it is for. When you give it a job, or its work clearly changes, the bot rewrites the line itself, in the same turn.
- **Yours.** Write the line with `rove bot set`, and the bot no longer replaces it. Set an empty one to let the bot write it again.

```bash
rove bot set scout --description "Watches the iOS release"
rove bot set scout --description ""
rove api bots                    # description, descriptionSource, state, lastActiveAt
```

Scripts and other tools can read this line, so keep keys, account names and private details out of it.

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

## After an update

After a Rove update that changes the code bots run on, bots restart one at a time and resume the same conversation. Rove waits while a bot is working, waiting for you, or running its own command. A message sent during the switch waits for the new engine.

If a conversation cannot reopen, look in `~/.rove/daemon.log` for the error.

## See also

- [Bots](BOTS.md)
- [Check-ins and home files](BOTS-CHECKINS.md): what lives in the home folder
