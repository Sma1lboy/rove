# Webhook URLs

A webhook URL lets an app that can only POST JSON, such as GitHub or a deploy service, send events to a [Webhooks channel](ROUTINES-INBOX.md). There is no token or key to copy.

![Two ways into a channel side by side: an encrypted token needs the URL, a public key and a token and the relay cannot read it; a webhook URL needs only the URL, or the URL and a GitHub secret, and the relay sees the request](assets/automation/routines-inbox-webhooks.svg)

**A webhook is not end-to-end encrypted.** The relay sees each request and could forge or replay one. Use a token when that matters.

## Make one

```bash
rove inbox token add --name "Deploys" --webhook json
```

This prints a private URL once. Post to it:

```bash
curl -sS -H 'content-type: application/json' -d '{"hello":"from a webhook"}' -w ' %{http_code}\n' <url>
```

**Connectors → Webhooks → New channel → Receives** makes one from the web client.

## GitHub, rotate, off

```bash
rove inbox token add --name "Repo events" --webhook github   # URL + a secret Rove makes; paste both into GitHub
rove inbox token add --name "Deploys" --webhook json         # a private URL that takes application/json
rove inbox token webhook "Grok Bot" on --github   # turn one on for an existing channel
rove inbox token webhook "Deploys" rotate         # new URL; the old one stops at once
rove inbox token webhook "Repo events" off        # refuse the URL; tokens keep working
```

The URL and secret show once.

- **JSON link:** the URL is the only credential. Whoever holds it can post JSON to this channel and nothing else.
- **GitHub:** every delivery needs a valid `X-Hub-Signature-256` over its raw body. Rove makes the secret; you cannot bring your own.
- **Never starts an agent.** An event is kept for you to read, or goes to the channel's bot or routine. On an `--agent` channel it is only kept.

## What the sender gets back

| Answer | Meaning |
| --- | --- |
| `202` | Handed over: stored, in the bot's chat, or routine queued |
| `200` | A ping, or a delivery id already handed over |
| `400` | Bad JSON or malformed GitHub headers |
| `401` | Missing or wrong GitHub signature |
| `404` | Unknown, off, expired or misconfigured URL |
| `409` | Same delivery still in progress, or bot or routine unavailable |
| `413` | Body over 1 MiB |
| `415` | Not `application/json` |
| `429` | Over the channel's rate |
| `503` | The handoff failed or took more than 8 s |
| `504` | Rove did not answer within 9 s |

A `503` or `504` can still land later, so a JSON sender that sends again may make a duplicate. A GitHub redelivery is skipped by its `X-GitHub-Delivery` once that delivery was handed over.

## See also

- [Send a channel to a bot](ROUTINES-INBOX-BOTS.md): let an event wake a bot
- [Events](ROUTINES-EVENTS.md): routines that fire on a webhook
