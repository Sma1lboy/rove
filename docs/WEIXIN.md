# WeChat (微信)

Talk to one of your bots from WeChat on your phone. Plain messages go to the bot WeChat is connected to; your slash commands like `/status` are answered directly by Rove.

![WeChat DMs from you and people you allowed go to the bot WeChat is connected to, your slash commands go directly to Rove, and unknown senders are dropped](assets/automation/weixin-routing.svg)

Rove never messages you unprompted. Every push message comes from your bot or a script calling `rove weixin send`.

## Requirements

- A personal WeChat account.
- A running Rove daemon. The TUI starts it automatically; on a headless machine, run `rove daemon start`.

While WeChat is bound, the daemon stays running after the last TUI closes. Run `rove weixin logout` to release that hold.

## Bind WeChat

```bash
rove weixin login
```

1. Run `rove weixin login` in a terminal.
2. In WeChat, open **扫一扫** and scan the QR code (or open the printed URL).
3. Confirm on your phone.

A running daemon picks up the new binding within seconds without restarting. The account that scans becomes the **owner** and is the only sender Rove answers by default.

**Connectors → WeChat** in the web client, **Settings → Chat apps** in the TUI and `rove weixin status` say whether messages arrive, and if not, why and what to do. An expired sign-in shows at once; a lost network shows after 50 seconds, because one healthy poll can take 35. Binding and unbinding happen in the terminal. A new binding is connected to no bot until you pick one (or pass `--bot`).

## The bot that answers

WeChat is one bot's way in. A plain message you send from WeChat goes to the bot WeChat is connected to, and that bot answers on WeChat. There is no separate WeChat session.

Connect WeChat to a bot in either place:

- In the web app, open the bot's panel and press the line under **WeChat**. Press it again to disconnect.
- Under **Connectors → WeChat**, pick the bot in **Answered by**.

```bash
rove weixin login --bot scout   # bind and connect in one step
rove weixin bot                 # which bot answers
rove weixin bot scout           # connect it to another bot (ids: rove api bots)
rove weixin bot off             # leave it with no bot
```

WeChat is connected to one bot at a time. While it is connected to no bot, or the bot was deleted, a plain message is not handled: the sender gets a reply saying so, Rove shows a notice, and the WeChat card says no bot answers.

Your messages reach the bot prefixed `[WeChat]`, followed by a line that tells it to answer with `rove weixin send` and end the turn with `[quiet]` once sending succeeds (so it does not repeat the reply in Rove unless sending failed or it has extra context for Rove). A message from someone you allowed arrives prefixed `[WeChat from <id>]`, so the bot knows it is not you; its reply still goes to you.

In the bot's chat in the web, desktop and phone, each WeChat message is a bubble on the right with a small label above it: **WeChat** for yours, the sender's id and **WeChat** for anyone else's, in a grey bubble. Pictures show in the bubble and other files as attachments. What the bot sent back with `rove weixin send` reads as its answer, marked **Sent to WeChat**: the text and attachments WeChat accepted, as `rove weixin send` reported them, so a send still running or one that failed is not marked. Rove records who wrote a message when it delivers it (`~/.rove/connectors/inbound.jsonl`); text inside a message cannot change the label. A message typed in Rove is not sent to WeChat.

Pictures, files, and videos are downloaded to `~/.rove/attachments/` (named `weixin-<date>-<message id>`), the folder that holds pictures attached in Rove, and passed to the bot as file paths. A picture shows in its bubble in the bot's chat. Nothing automatically cleans them up.

| Message | What happens |
|---|---|
| Plain text (no leading `/`) | Goes to the bot; a stopped bot is started again |
| `/status`, `/gates`, `/answer …`, `/clear …` | From you: answered directly by Rove (see [commands](WEIXIN-COMMANDS.md)). From someone you allowed: a short reply that commands are for the owner |

To start work in a repository or message another session, ask the bot. The `/send`, `/add` and `/new` commands are gone.

### Upgrading from the WeChat session

Before bots owned chat apps, WeChat had a session of its own (**WeChat** at the bottom of the sidebar). The first time the daemon starts after the upgrade, a WeChat that is already bound is connected to the built-in **Rove** bot, once. If you deleted the Rove bot, WeChat is left with no bot until you pick one. The old WeChat sessions are archived, not deleted: their conversations are still under archived sessions. A bot you connect afterwards is never changed back.

## Unbind

```bash
rove weixin logout
```

Deletes stored credentials and poll state. The undelivered log remains on disk.

## Limits

- Direct messages only; group chats are ignored.
- Voice messages work only when WeChat attaches a transcript; the bot cannot send voice messages.
- One WeChat binding per Rove home; running `login` with another account replaces it.
- Replies are in English.

## Where things live

Files live under `~/.rove/weixin/` (or `$ROVE_HOME_DIR/.rove/weixin/`), directory `0700`, files `0600`:

| File | Holds |
|---|---|
| `account.json` | Bot id, token, owner, allowed users, the Rove bot that answers |
| `state.json` | Poll position, reply windows, refused senders, recent message ids |
| `undelivered.jsonl` | Failed or out-of-window outbound messages |

Bot tokens are never written to the daemon log.

## In this section

- [WeChat slash commands](WEIXIN-COMMANDS.md)
- [Push messages and senders](WEIXIN-PUSH.md)

## See also

- [Routines](ROUTINES.md)
- [Lark](LARK.md)
- [CLI reference](CLI.md)
