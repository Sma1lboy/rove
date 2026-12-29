# Lark (飞书)

Talk to one of your Rove bots from Lark: DM the Lark bot, or @ it in a group.
The Rove bot it is connected to answers in the message's thread, does quick
things itself, and starts Rove sessions for real work.

![Lark DMs and group mentions arrive through lark-cli into the daemon allowlist, where allowed messages get an OnIt reaction, go to the Rove bot Lark is connected to, and finish with a thread reply and DONE](assets/automation/lark-flow.svg)

Rove reaches Lark through [lark-cli](https://www.npmjs.com/package/@larksuite/cli).
lark-cli holds the Lark app and its credentials; Rove stores none of them.

## What this needs

- lark-cli: `npm i -g @larksuite/cli`.
- A running Rove daemon. The daemon listens for messages, so nothing arrives
  while it is stopped. While Lark is connected, the daemon does not stop itself
  when the last TUI closes.

## Connect

```console
$ rove lark connect
Lark connected: bot "Sma1lAgent".
Allowed: you (ou_…) and 0 more.
Not connected to a Rove bot yet: pick one in a bot's panel in Rove, or rove lark bot <id>.
```

`connect` does the setup lark-cli still needs:

1. If lark-cli has no app, it runs `lark-cli config init --new`, which creates
   one in your browser. Pass `--brand lark` for Lark outside China (the
   default is Feishu).
2. It checks that the app's bot answers.
3. If lark-cli has no signed-in user, it runs `lark-cli auth login` so Rove
   learns your own open_id. You are added to the allowed senders.

A daemon that is already running starts listening within a few seconds.
**Connectors → Lark** shows it as set up.

## When messages stop arriving

**Connectors → Lark** in the web app, **Settings → Chat apps** in the TUI and
`rove lark status` all say the same thing: receiving, connecting, or not
receiving. When nothing arrives they add the reason and what to do:

| Reason | What to do |
| --- | --- |
| lark-cli can't read its key from the macOS keychain | Run `lark-cli config keychain-downgrade` once in Terminal |
| The sign-in no longer works | Run `lark-cli config init` |
| lark-cli isn't installed, or isn't on the daemon's `PATH` | `npm i -g @larksuite/cli` |
| Lark can't be reached | Check this computer's network |
| Lark refuses the connection, or it keeps closing | Rove keeps trying; the daemon log has the details |

A drop shorter than 15 seconds is not shown. Rove retries by itself, at most
5 minutes apart, and the status changes back when messages arrive again.
`rove lark connect` retries at once.

## Who gets through

A message reaches the bot only when a person sent it, it is a DM to the bot
or @-mentions it in a group, and the sender is allowed. Everything else is
ignored. Lark sometimes delivers a message twice; the bot sees it once.

```bash
rove lark allow <open_id>   # let another person talk to the bot
rove lark deny <open_id>
```

A refused sender's open_id is in the daemon log (`not allowed (rove lark allow ou_…)`).

## The bot that answers

Lark is one Rove bot's way in. An admitted message goes to the Rove bot Lark is
connected to, and that bot answers in the message's thread. There is no
separate Lark session.

Connect Lark to a bot in either place:

- In the web app, open the bot's panel and press the line under **Lark**.
  Press it again to disconnect.
- Under **Connectors → Lark**, pick the bot in **Answered by**.

```bash
rove lark connect --bot scout   # connect Lark and pick its bot in one step
rove lark bot scout             # connect it to another bot (ids: rove api bots)
rove lark bot off               # leave it with no bot
```

Lark is connected to one bot at a time. While it is connected to no bot, or the
bot was deleted, a message is not handled: it gets a reply in the thread saying
so, Rove shows a notice, and the Lark card says no bot answers.

Each message reaches the bot as `[Lark] DM|group … from <open_id>`, marked
`not the owner` when someone else you allowed wrote it, with its `message_id`,
followed by a line that tells it how to reply (with
`lark-cli im +messages-reply` in the message's thread), to end the turn with
`[quiet]` once sending succeeds so it does not repeat the reply in Rove (unless
sending failed or it has extra context for Rove), and the tone to use.

Each message handed to the bot gets an **OnIt** reaction at once and **DONE**
when the bot's turn ends. If the bot's engine has exited, the message restarts
it first. A message Rove could not hand to the bot gets **ERROR**.
An emoji a bot puts on your Lark message shows in Rove's chat and is not sent to Lark yet.

In the bot's chat in the web, desktop and phone, each Lark message is a
bubble on the right with a small label above it: **Lark** for the owner's, the
sender's open_id and **Lark** for anyone else's, in a grey bubble. The text the
bot sent with `lark-cli im +messages-reply` reads as its answer, marked
**Sent to Lark**, once the command succeeded. Text the shell builds (`$(...)`,
`$VAR`, `@file`) is not known to Rove, so that reply stays a plain command row. Rove records who wrote a message when it delivers it
(`~/.rove/connectors/inbound.jsonl`); text inside a message cannot change the
label.

### Upgrading from the Lark session

Before bots owned chat apps, Lark had a session of its own (**Lark** at the
bottom of the sidebar). The first time the daemon starts after the upgrade, a
Lark that is already connected is connected to the built-in **Rove** bot, once.
If you deleted the Rove bot, Lark is left with no bot until you pick one. The
old Lark session is archived, not deleted: its conversation is still under
archived sessions. A bot you connect afterwards is never changed back.

```bash
rove lark tone "简短直接，结论先说"   # how the bot sounds on Lark; every message carries it
rove lark tone                          # back to the default
rove lark status                        # Lark bot, the Rove bot that answers, allowed senders, tone
rove lark disconnect                    # stop listening; the lark-cli app stays
```
