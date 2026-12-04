# Inbox for outside agents

Receive end-to-end encrypted messages from external agents or CI through Rove's relay (`rove --web` must be running; no public host needed).

![Outside agents post encrypted messages through the relay to rove --web, where notify tokens stop at External messages and agent tokens start an untrusted session](assets/automation/routines-inbox.svg)

**Tokens created with `--agent` or `--to routine:<id>` can start sessions on this computer automatically.** Without `--agent`, incoming messages only display under **External messages** and never start an agent.

```bash
rove inbox token add --name "Grok Bot" --rate 2/s --burst 5 --daily 200 --expires 30d
```

This prints the inbox URL, public key, one-time token, a test command, and a ready-to-paste prompt for the sending agent (also available in **Connectors → Inbox**).

| `kind` | What happens |
|---|---|
| `notify` (default) | One row per token until you click **give to an agent** |
| `agent` | Starts your default engine (or `--to routine:<id>`) in `<home>/.rove/inbox`, marked untrusted |

Messages render as Markdown and can include up to 4 pictures (`--image`, PNG/JPEG/GIF/WebP; 1 MB max per request / ~700 KB for images, 4 MB/hour per token).

```bash
rove inbox token list
rove inbox token revoke grok-bot
rove inbox rotate                    # new address and key; tokens stay
rove inbox send <url> --pubkey <key> --token <token> --text "Build passed" --image shot.png
```

HTTP responses to senders: `202` delivered, `404` `rove --web` offline (not queued), `401` bad/expired token or stale timestamp (>5 min), `413` over 1 MB or unsupported image, `429` rate/hourly/daily cap hit, `409` target routine paused or deleted.
