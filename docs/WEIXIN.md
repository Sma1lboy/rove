# WeChat (微信)

Check on Rove and send work from WeChat on your phone. Plain messages go to your WeChat agent; slash commands like `/status` are answered directly by Rove.

![Allowed WeChat DMs route plain messages to your WeChat agent and slash commands directly to Rove, while unknown senders are dropped](assets/automation/weixin-routing.svg)

Rove never messages you unprompted. Every push message comes from your agent or a script calling `rove weixin send`.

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

The web client shows connection status under **Connectors → Chat**; binding and unbinding happen in the terminal.

## Your WeChat agent

Your first plain message creates a pinned session in `~/.rove/weixin/agent` running your default engine. Your messages arrive prefixed `[WeChat]`, and the agent replies using `rove weixin send`. A message from someone you allowed arrives prefixed `[WeChat from <id>]`, so the agent knows it is not you; its reply still goes to you.

In the web, desktop and phone chat of that session, each WeChat message is a bubble on the right with a small label above it: **WeChat** for yours, the sender's id and **WeChat** for anyone else's, in a grey bubble. What the agent sent back with `rove weixin send "<text>"` reads as its answer, marked **Sent to WeChat**. Rove records who wrote a message when it delivers it (`~/.rove/connectors/inbound.jsonl`); text inside a message cannot change the label. A message typed in Rove is not sent to WeChat.

Pictures, files, and videos are downloaded to `~/.rove/weixin/inbox/` and passed to the agent as file paths. Nothing automatically cleans `~/.rove/weixin/inbox/`.

| Message | What happens |
|---|---|
| Plain text (no leading `/`) | Sends to live conversation; restarts dead engine |
| `/new` or `/new <text>` | Starts a new engine tab in the WeChat session |
| `/status`, `/gates`, `/send …` | Answered directly by Rove (see below) |

Point WeChat at an existing session instead of the default one:

```bash
rove weixin agent                 # show current WeChat agent and tabs
rove weixin agent 0042 [tab-2]    # bind to an existing session
rove weixin agent off             # return to the default WeChat session
```

In the web app, a bot's panel has the same switch on its WeChat card: on sends WeChat messages to that bot, off sends them back to the session that had them before.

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
| `account.json` | Bot id, token, owner, allowed users |
| `state.json` | Poll position, reply windows, refused senders |
| `undelivered.jsonl` | Failed or out-of-window outbound messages |

Bot tokens are never written to the daemon log.

## In this section

- [WeChat slash commands](WEIXIN-COMMANDS.md)
- [Push messages and senders](WEIXIN-PUSH.md)

## See also

- [Routines](ROUTINES.md)
- [Lark](LARK.md)
- [CLI reference](CLI.md)
