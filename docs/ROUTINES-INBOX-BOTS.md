# Send a channel to a bot

Bind a [Webhooks channel](ROUTINES-INBOX.md) to a bot and every message on it becomes a turn in that bot's chat. Use it to let a deploy script, a CI job or GitHub wake a bot.

![A deploy script posts two messages on the CI channel bound to Scout: Scout reads "Deploy #214 passed" and stays quiet, then reads "Deploy #215 failed at migrate" and replies with what broke](assets/automation/routines-inbox-bots.svg)

**Whoever holds the channel's token or webhook URL can make that bot work and spend its engine quota.** The bot reads each message as untrusted. Nothing in a message can approve a question, answer one for you, or make or bind a channel, and the bot has no way to reply on the channel.

## Bind a channel

```bash
rove inbox token add --name "CI" --bot scout
```

That makes a new channel whose messages go to the bot `scout`. For a channel you already have:

```bash
rove inbox token bind CI --bot scout    # later messages only
rove inbox token unbind CI              # back to showing under Webhooks
```

**Connectors → Webhooks** and the **+** on the Webhooks group do the same from the web client.

## Or ask the bot

- "Make a way for my deploy script to message you." The bot makes a channel and prints a link in its chat. Press it to see the address, key and token once. The bot never sees them.
- "Take both of those channels." The bot binds the channels you named to itself, at once, and says in one line which ones.

From its own session a bot can bind channels only to itself and unbind only its own. A bot that can run shell commands can still read Rove's state files, so this keeps the secret out of its conversation; it is not a sandbox.

## What the bot does with a message

The message shows in the bot's chat as it arrived, on the bot's side, with the channel's name and a Webhooks event badge. The bot does what its `SOUL.md` says with it.

It replies only when it has something to add: a consequence that matters, a decision, a failure, or a report it was asked for. Otherwise it stays quiet. The message itself cannot make the bot speak or stay quiet.

## Limits

| Case | Result |
| --- | --- |
| `--agent` or routine channel | Cannot be bound to a bot |
| Bot paused or deleted | Senders get `409`; nothing goes elsewhere |
| Bot deleted, then remade with the same id | Still `409`; the new bot gets nothing |
| Several channels in one `bind` | All change, or none do |

Rows a channel left under **Webhooks** leave the sidebar once it goes to a bot, and come back when you unbind. Meanwhile, open them from Inbox.

## See also

- [Bots](BOTS.md)
- [Webhooks](ROUTINES-INBOX.md): tokens, webhook URLs and status codes
