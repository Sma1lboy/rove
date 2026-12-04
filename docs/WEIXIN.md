# WeChat (微信)

Check on Rove and send work from WeChat on your phone. Plain messages go to your WeChat agent; slash commands like `/status` are answered directly by Rove.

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

Your first plain message creates a pinned session in `~/.rove/weixin/agent` running your default engine. Your messages arrive prefixed `[WeChat]`, and the agent replies using `rove weixin send`.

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

## Slash commands

Start every command with `/` (for example `/status` or `/send 0042 rebase`).

| Command | What happens | Equivalent `rove api` |
|---|---|---|
| `status` (`s`, `状态`) | Lists counts and active/waiting sessions | `context` |
| `status <repo>` | Same, filtered to one workspace | `context --repo` |
| `send <id> <text>` | Types text into the session's engine | `send --task-id <id> --plain` |
| `send <id> tab-2 <text>` | Types text into a specific tab | `… --tab tab-2` |
| `add <repo> <prompt>` | Starts a new session in that repo | `add --repo <repo> --prompt` |
| `gates` (`decisions`, `决定`) | Lists open decisions waiting on you | `gates` |
| `answer g-12 b [note]` | Answers decision `g-12` with option `b` | `gate-answer --gate g-12 --option b` |
| `answer g-12 - <text>` | Free-text answer on an optioned decision | `gate-answer … --text` |
| `answer g-12 <text>` | Answers a free-text decision | `gate-answer … --text` |
| `clear d-41` | Dismisses an unreported-delivery alert | `attention-dismiss --delivery d-41` |
| `help` (`帮助`) | Prints command list | |

- `<id>` is the 6-character code shown by `/status` (4+ trailing characters work if unique).
- `<repo>` is a saved workspace's directory name (or full path if ambiguous).
- Long replies split into at most three messages; extra lines are truncated.

## Push messages from scripts or agents

```bash
rove weixin send "deploy finished"
rove weixin send --subject "[nightly]" --file report.md
rove weixin send --attach chart.png --attach weekly.md "this week"
some-check | rove weixin send
```

- `--file <path>` sends the file's text as the message body.
- `--attach <path>` (repeatable, up to 100 MB each) sends images, videos, or files as separate attachments.
- `rove weixin send` works even when the daemon is stopped.

**24-hour reply window:** WeChat only accepts bot-initiated messages if the owner messaged the bot in the last 24 hours. Outside that window, `rove weixin send` logs the message to `~/.rove/weixin/undelivered.jsonl` and exits `1`. Send any message (such as `/s`) to reopen the window.

To forward routine reports to your WeChat agent, create or update the routine with `--notify` ([Routines](ROUTINES.md#tell-me-on-wechat)). Reports are picked up every 20 seconds and delivered to your WeChat agent, which decides whether to message you.

## Allow or deny other senders

Messages from unknown accounts are silently dropped and logged under **Refused senders** in `rove weixin status`.

```bash
rove weixin status            # view binding, reply windows, refused ids
rove weixin allow <user-id>   # allow another WeChat user
rove weixin deny <user-id>    # revoke access
```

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

## See also

- [Routines](ROUTINES.md)
- [Lark](LARK.md)
- [CLI reference](CLI.md)
