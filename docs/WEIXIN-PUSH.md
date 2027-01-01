# Push messages and senders

Send outbound updates and files to your WeChat from any script, agent, or routine within WeChat's 24-hour reply window.

![Outbound WeChat pushes deliver when the owner messaged within the last 24 hours, or log to undelivered.jsonl and exit 1 once the window closes](assets/automation/weixin-push.svg)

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
- On success it prints `Sent to WeChat: {"text":…,"files":[…]}`, the text and attachments WeChat accepted.

**24-hour reply window:** WeChat only accepts bot-initiated messages if the owner messaged the bot in the last 24 hours. Outside that window, `rove weixin send` logs the message to `~/.rove/weixin/undelivered.jsonl` and exits `1`. Send any message (such as `/s`) to reopen the window.

To forward routine reports to the bot WeChat is connected to, create or update the routine with `--notify` ([Routines](ROUTINES-REPORTS.md#tell-me-on-wechat)). Reports are picked up every 20 seconds and delivered to that bot, which decides whether to message you.

## Allow or deny other senders

Messages from unknown accounts are silently dropped and logged under **Refused senders** in `rove weixin status`.

```bash
rove weixin status            # view binding, reply windows, refused ids
rove weixin allow <user-id>   # let another WeChat user talk to the bot
rove weixin deny <user-id>    # revoke access
```

Someone you allow can write to the bot; the bot knows the message is not from you, and its answers go to you. [Slash commands](WEIXIN-COMMANDS.md) stay yours.
