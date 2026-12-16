# Inbox for outside agents

Receive end-to-end encrypted messages from external agents or CI through Rove's relay (`rove --web` must be running; no public host needed).

![Outside agents post encrypted messages through the relay to rove --web, where notify tokens stop at External messages and agent tokens start an untrusted session](assets/automation/routines-inbox.svg)

**Tokens created with `--agent` or `--to routine:<id>` can start sessions on this computer automatically.** Without `--agent`, incoming messages only display under **External messages** and never start an agent.

```bash
rove inbox token add --name "Grok Bot" --rate 2/s --burst 5 --daily 200 --expires 30d
```

This prints the inbox URL, public key, one-time token, a test command, and a ready-to-paste prompt for the sending agent (also available in **Connectors → Encrypted inbox**).

The name is yours to pick, in any language and with spaces, and no two channels share one. Each channel also gets a random id such as `ch-3f9a1c07be`, which never changes; `--id` sets one instead. Rename a channel or pick its icon with the pencil next to its name, or `rove inbox token edit <id|name> --name "Nightly builds" --icon hammer` (`--icon default` goes back to the inbox icon). The icons are inbox, bell, alert-triangle, chart, hammer, git-pull-request, robot and mail. Only the name or icon changes: the token, the address, where messages go, the limits and the rows it already made stay as they were, and later messages land in the same row. Each message keeps the icon its channel had when it arrived, so a new icon shows on new messages only; messages from before icons existed show the inbox icon.

| `kind` | What happens |
|---|---|
| `notify` (default) | One row per token until you click **give to an agent** |
| `agent` | Starts your default engine (or `--to routine:<id>`) in `<home>/.rove/inbox`, marked untrusted |

## Send a channel to a bot

A token can go to one bot instead. Every message becomes a turn in that bot's own chat, shown on the bot's side with the channel's name and an External message badge, never as you. The bot reads it fenced as untrusted, gets no way to reply on the channel, and nothing in the message can approve a question, answer one for you, or make, bind or hand out a channel.

```bash
rove inbox token add --name "CI" --bot scout      # bound at birth
rove inbox token bind CI --bot scout               # an existing notify-only token; later messages only
rove inbox token unbind CI                         # back to notify only
rove inbox token issue <id>                        # a new secret; the old one stops at once
```

**Whoever already holds a token you bind can make that bot work and spend its engine quota.** `--agent` and routine tokens cannot be bound. Each binding remembers which bot it was: a bot deleted and made again under the same id gets nothing, and its messages are refused with `409`, not sent anywhere else.

Ask a bot for a channel in its chat ("make a way for my deploy script to message you") and it runs `rove inbox token add --bot self`. From a bot's session that makes a channel with no secret and prints a link; press it in the chat to see the address, key and token once. The bot never sees them. The link works once, and stops working when the channel is changed, revoked or expires. A bot that can run shell commands can still read Rove's state files: this keeps the secret out of its conversation, it is not a sandbox.

Ask a bot to take channels you already have ("both of those") and it runs `rove inbox token bind <id|name>... --bot self` itself. It takes effect at once, with no extra confirmation, and the bot says in one line which channels now go to it. Several channels change together or not at all. From a bot's session it can bind only to itself (taking a channel off another bot included), `unbind` gives back only channels bound to it, and `--agent` or routine tokens stay out of reach. Binding changes where later messages go; it never touches or shows a token.

**Connectors → Encrypted inbox** and the **+** on the External messages group make channels, show where each one goes, and change it.

Rows a channel left under External messages before it went to a bot leave the sidebar, and the group goes when none are left; the change shows within a second wherever the bind came from. A row stays when you started a session on it, its bot is gone or paused, or it holds an older message that two channels with the same name could have sent. Unbind and it comes back. The rows and their unread marks are not changed: open them from Inbox, or on a computer type `/` in the sidebar to search for them.

Messages render as Markdown and can include up to 4 pictures (`--image`, PNG/JPEG/GIF/WebP; 1 MB max per request / ~700 KB for images, 4 MB/hour per token).

```bash
rove inbox token list
rove inbox token revoke <id>
rove inbox rotate                    # new address and key; tokens stay
rove inbox send <url> --pubkey <key> --token <token> --text "Build passed" --image shot.png
```

HTTP responses to senders: `202` delivered, `404` `rove --web` offline (not queued), `401` bad/expired token or stale timestamp (>5 min), `413` over 1 MB or unsupported image, `429` rate/hourly/daily cap hit, `409` target routine paused or deleted, or target bot paused, deleted or made again, `503` the bot's session did not take the message.
