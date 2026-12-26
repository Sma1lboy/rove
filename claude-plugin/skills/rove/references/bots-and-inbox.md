# Bots and the inbox

## Make a bot (a standing personal agent)

```bash
rove api bot-create --name Scout --prompt "Each morning, tell me which of my pull requests need me."
```

One command makes it, opens its pinned session and sends its first message, so it is in the
sidebar and greets the owner with no `send` from you. Returns `bot.id`, `home`, `taskId`.
`rove api bots` lists them, each with its one-line `description`, `state` and `lastActiveAt`.
`rove api bot-describe --id BOT --text "…"` (at most 60 characters) writes that line when the owner asks.

- `--soul-file PATH` gives its whole SOUL.md in place of `--prompt`.
- `--hello TEXT` is its first thing to do; `--no-hello` when you will send it yourself.
- `--look JSON` is its face: pick the parts that best fit its name and job, unlike the other bots'.
  `rove api bot-look` lists the parts and what each bot wears. Left out, Rove picks a free one.
  `rove api bot-look --id BOT --look JSON` changes a bot's face when the owner asks.
- `--engine`, `--model` set the rest.
- `--from URL|PATH` installs a bot package: JSON `{ name, id?, prompt?, soul?, look?, routines?, requires? }`.
  `soul` is its whole SOUL.md, `routines` deliver into its chat, and `requires` stops the
  install with `BOT_REQUIREMENTS_MISSING` when a connector, mod or CLI is missing.

One bot can hold several conversations at once, with the same purpose and memory and separate messages:
`rove api bot-chat --id BOT --title "<topic>" --prompt-file -` opens one under the bot and sends its first
message (`--bring` adds the main points of its main chat). Use it when the owner asks, or, as a bot, for a
long, unrelated or parallel topic; never for what one reply settles.

Are you a bot yourself? Follow the make-bot skill in your home: the owner approves the draft
first and you pass `--gate g-N` (`BOT_NEEDS_OWNER_OK` without it).

## Let an outside agent, a CI job or a webhook reach the owner

This is `rove inbox`, not `rove api` (`rove inbox --help`). Messages are rows in the Webhooks
workspace.

- `rove inbox token add --name N` prints the token once, plus the prompt to hand that agent.
- `--agent` lets that sender start an agent: add it only when the owner wants that.
  `--to routine:<id>` starts a routine instead; `--bot <id>` makes every message a turn in that
  bot's chat.
- `rove inbox token add --name N --webhook github|json` takes a webhook (GitHub signed, or a
  private JSON link); `token webhook ID on|rotate|off` changes it. A webhook never starts an
  agent on its own.
- A bot asked to take existing channels runs `rove inbox token bind <id|name>... --bot self`
  (`unbind` gives back its own). It takes effect at once, several in one go.
- A bot asked to rename a channel or change its icon runs
  `rove inbox token edit <id|name> --name N --icon ICON|default`, or `--logo FILE.png` for its
  own logo (PNG, 16-512 px, at most 256 KB). Nothing else on the channel changes.
