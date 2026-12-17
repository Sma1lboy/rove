# Webhooks (外部事件)

A Webhooks channel lets a script, a CI job, GitHub or another agent send messages into your Rove. Messages come through Rove's relay, so you need no public host, only `rove --web` running. The CLI is still `rove inbox`.

![Outside agents post encrypted messages through the relay to rove --web, where notify tokens stop at Webhooks and agent tokens start an untrusted session](assets/automation/routines-inbox.svg)

**A channel made with `--agent` or `--to routine:<id>` starts sessions on this computer by itself.** Without those flags, a message is only shown under **Webhooks** and never starts an agent.

## Make a channel

```bash
rove inbox token add --name "Grok Bot" --rate 2/s --burst 5 --daily 200 --expires 30d
```

This prints the inbox URL, the public key, a one-time token, a test command, and a prompt to paste into the sending agent. **Connectors → Webhooks → New channel** makes one too.

The sender posts with the three values it was given:

```bash
rove inbox send <url> --pubkey <key> --token <token> --text "Build passed" --image shot.png
```

Messages are end-to-end encrypted and render as Markdown, with up to 4 pictures (`--image`, PNG/JPEG/GIF/WebP).

## Where a message goes

| Channel made with | What each message does |
| --- | --- |
| No extra flag | Shows in one row under **Webhooks** |
| `--agent` | Starts your default engine in `<home>/.rove/inbox`, marked untrusted |
| `--to routine:<id>` | Runs that routine |
| `--bot scout` | Becomes a turn in that bot's chat |

On a row under **Webhooks**, click **give to an agent** to start a session on it yourself.

## Webhook URLs

For an app that can only POST to a URL, such as GitHub, give the channel a webhook instead of a token:

```bash
rove inbox token add --name "Deploys" --webhook json
```

See [Webhook URLs](ROUTINES-INBOX-WEBHOOKS.md).

## Send a channel to a bot

A channel bound to a bot turns every message into a turn in that bot's chat. See [Send a channel to a bot](ROUTINES-INBOX-BOTS.md).

## Rename a channel or change its icon

```bash
rove inbox token edit "Grok Bot" --name "Nightly builds" --icon hammer
rove inbox token edit "Nightly builds" --logo logo.png
```

In the web client, use the pencil next to the channel's name.

- A name can be in any language, with spaces. No two channels share one.
- Icons: `inbox`, `bell`, `alert-triangle`, `chart`, `hammer`, `git-pull-request`, `robot`, `mail`. `--icon default` goes back to the inbox icon.
- A logo from the CLI is a PNG of 16 to 512 pixels on each side, at most 256 KB.
- Each channel has a fixed id such as `ch-3f9a1c07be`; `--id` on `token add` sets your own.

Only the name and picture change. The token, the address, where messages go and the limits stay, and older messages show the new name too.

## Manage channels

```bash
rove inbox token list
rove inbox token revoke <id>
rove inbox token issue <id>          # a new secret; the old one stops at once
rove inbox rotate                    # new address and key; every old address stops working
```

## What a token sender gets back

| Answer | Meaning |
| --- | --- |
| `202` | Delivered |
| `401` | Bad or expired token, or a timestamp over 5 minutes old |
| `404` | `rove --web` is offline; the message is not queued |
| `409` | The target routine or bot is paused, deleted or remade |
| `413` | Over 1 MB, or an unsupported image |
| `429` | Rate, hourly or daily cap hit |
| `503` | The bot's session did not take the message |

One request carries at most 1 MB (about 700 KB of images), and one token 4 MB an hour.

## See also

- [Webhook URLs](ROUTINES-INBOX-WEBHOOKS.md): GitHub and plain JSON senders
- [Events](ROUTINES-EVENTS.md): routines that fire on a webhook
- [Routines](ROUTINES.md)
