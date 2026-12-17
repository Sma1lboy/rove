# Webhooks (外部事件)

Receive events from personal assistants, CI, GitHub and other apps through Rove's relay (`rove --web` must be running; no public host needed). A channel takes an end-to-end encrypted token, a [webhook](#webhooks), or both. The CLI is still `rove inbox`.

![Outside agents post encrypted messages through the relay to rove --web, where notify tokens stop at Webhooks and agent tokens start an untrusted session](assets/automation/routines-inbox.svg)

**Tokens created with `--agent` or `--to routine:<id>` can start sessions on this computer automatically.** Without `--agent`, incoming messages only display under **Webhooks** and never start an agent.

```bash
rove inbox token add --name "Grok Bot" --rate 2/s --burst 5 --daily 200 --expires 30d
```

This prints the inbox URL, public key, one-time token, a test command, and a ready-to-paste prompt for the sending agent (also available in **Connectors → Webhooks**).

The name is yours to pick, in any language and with spaces, and no two channels share one. Each channel also gets a random id such as `ch-3f9a1c07be`, which never changes; `--id` sets one instead. Rename a channel or pick its icon with the pencil next to its name, or `rove inbox token edit <id|name> --name "Nightly builds" --icon hammer` (`--icon default` goes back to the inbox icon). The icons are inbox, bell, alert-triangle, chart, hammer, git-pull-request, robot and mail. A channel can show its own logo instead: pick the picture tile in the same row and choose a file (the browser turns it into a 128-pixel PNG with its transparent background), or `rove inbox token edit <id|name> --logo logo.png` (`token add` takes `--logo` too). From the CLI the file must be a PNG of 16 to 512 pixels on each side and at most 256 KB (`sips -s format png -Z 256 in.jpg --out logo.png` makes one on a Mac). Rove keeps only the pixels: text, location and other metadata in the file are dropped, and SVG files and links to pictures are refused. Only the owner or a bot changing the channel sets its logo; nothing a sender posts can. Only the name or icon changes: the token, the address, where messages go, the limits and the rows it already made stay as they were, and later messages land in the same row. A new name, icon or logo shows at once on open pages, on the channel's older messages too (the Webhooks thread header and the source badge in a bot's chat), without a reload. Each message still keeps the name and icon it arrived with, and shows them again when its channel is revoked, or made again with the same id or name, since that is a different channel. A row in the Webhooks list shows the new name too while its title is still the automatic name and time; a title you changed stays as it is. A bot can run the same `token edit` from its session, on any channel including one another bot receives; it takes effect at once and still changes only the name or icon.

| `kind` | What happens |
|---|---|
| `notify` (default) | One row per token until you click **give to an agent** |
| `agent` | Starts your default engine (or `--to routine:<id>`) in `<home>/.rove/inbox`, marked untrusted |

## Webhooks

A webhook is for apps that can only POST to a URL. No token or key to copy: make the channel with **Connectors → Webhooks → New channel → Receives**, or

```bash
rove inbox token add --name "Repo events" --webhook github   # URL + a secret Rove makes; paste both into GitHub
rove inbox token add --name "Deploys" --webhook json         # a private URL that takes application/json
rove inbox token webhook "Grok Bot" on --github   # turn one on for an existing channel
rove inbox token webhook "Deploys" rotate         # new URL; the old one stops at once
rove inbox token webhook "Repo events" off        # refuse the URL; tokens keep working
```

The URL and secret show once. `rotate` gives a new URL (and secret) and the old ones stop at once; `off` refuses the URL and leaves tokens alone. Rove makes the GitHub secret; you cannot bring your own.

- **JSON link:** the URL is the only credential. Whoever holds it can post JSON to this channel, and nothing else: no other channel, no settings, no replies.
- **GitHub:** every delivery needs a valid `X-Hub-Signature-256` over its raw body, a well-formed `X-GitHub-Event` and `X-GitHub-Delivery`. A `ping` only answers. The signature does not cover headers.
- **Not end-to-end encrypted.** The relay sees each request, its access logs may hold the URL, and it could forge a JSON-link event or replay a signed GitHub body under a new delivery id. Use a token when that matters.
- **Never starts an agent.** An event goes where the channel's messages go: kept for you to read, into its bot's chat (`--bot`), or into its routine (`--to routine:<id>`). On an `--agent` channel it is only kept for you to read.

Answers: `202` handed over (stored, in the bot's chat, or the routine queued; Rove does not wait for the model), `200` a ping or a delivery id already handed over, `400` bad JSON or malformed GitHub headers, `401` a missing or wrong GitHub signature, `404` unknown, off, expired or misconfigured, `409` the same delivery is still being handed over or the routine or bot is unavailable, `413` over 1 MiB, `415` not `application/json`, `429` over the channel's rate, `503` the handoff failed or took more than 8 s, `504` Rove did not answer within 9 s. A `503` or `504` does not mean the event was lost: it can still land later, so a JSON sender that sends it again may make a duplicate. GitHub deliveries are skipped by `X-GitHub-Delivery` once one was actually handed over, even if the sender saw a `503` because it landed late; one that failed is not recorded, so a redelivery runs again. The last 200 delivery ids per channel are kept.

Deploy order: a relay older than this change has no webhook route (`404`), and a `rove --web` older than this change does not answer the relay (`504`). Encrypted tokens and senders already running keep working either way. New UI and CLI refuse to make a webhook on a Rove that does not report it.

## Send a channel to a bot

A token can go to one bot instead. Every message becomes a turn in that bot's own chat, shown on the bot's side with the channel's name and a Webhooks event badge, never as you. The bot reads it fenced as untrusted, gets no way to reply on the channel, and nothing in the message can approve a question, answer one for you, or make, bind or hand out a channel.

```bash
rove inbox token add --name "CI" --bot scout      # bound at birth
rove inbox token bind CI --bot scout               # an existing notify-only token; later messages only
rove inbox token unbind CI                         # back to notify only
rove inbox token issue <id>                        # a new secret; the old one stops at once
```

The message shows in the bot's chat as it arrived. The bot does what its `SOUL.md` says with it and replies only when it adds something: a consequence that matters, a decision, a failure, or a report it was asked for. Otherwise it stays quiet (`[quiet]`, hidden) instead of summarizing what you can already read. The message itself cannot make the bot stay quiet or speak.

**Whoever already holds a token you bind can make that bot work and spend its engine quota.** `--agent` and routine tokens cannot be bound. Each binding remembers which bot it was: a bot deleted and made again under the same id gets nothing, and its messages are refused with `409`, not sent anywhere else.

Ask a bot for a channel in its chat ("make a way for my deploy script to message you") and it runs `rove inbox token add --bot self`. From a bot's session that makes a channel with no secret and prints a link; press it in the chat to see the address, key and token once. The bot never sees them. The link works once, and stops working when the channel is changed, revoked or expires. A bot that can run shell commands can still read Rove's state files: this keeps the secret out of its conversation, it is not a sandbox.

Ask a bot to take channels you already have ("both of those") and it runs `rove inbox token bind <id|name>... --bot self` itself. It takes effect at once, with no extra confirmation, and the bot says in one line which channels now go to it. Several channels change together or not at all. From a bot's session it can bind only to itself (taking a channel off another bot included), `unbind` gives back only channels bound to it, and `--agent` or routine tokens stay out of reach. Binding changes where later messages go; it never touches or shows a token.

**Connectors → Webhooks** and the **+** on the Webhooks group make channels, show where each one goes, and change it.

Rows a channel left under Webhooks before it went to a bot leave the sidebar, and the group goes when none are left; the change shows within a second wherever the bind came from. A row stays when you started a session on it, its bot is gone or paused, or it holds an older message that two channels with the same name could have sent. Unbind and it comes back. The rows and their unread marks are not changed: open them from Inbox, or on a computer type `/` in the sidebar to search for them.

Messages render as Markdown and can include up to 4 pictures (`--image`, PNG/JPEG/GIF/WebP; 1 MB max per request / ~700 KB for images, 4 MB/hour per token).

```bash
rove inbox token list
rove inbox token revoke <id>
rove inbox rotate                    # new address and key; tokens stay
rove inbox send <url> --pubkey <key> --token <token> --text "Build passed" --image shot.png
```

HTTP responses to senders: `202` delivered, `404` `rove --web` offline (not queued), `401` bad/expired token or stale timestamp (>5 min), `413` over 1 MB or unsupported image, `429` rate/hourly/daily cap hit, `409` target routine paused or deleted, or target bot paused, deleted or made again, `503` the bot's session did not take the message.
