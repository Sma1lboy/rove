# WeChat slash commands

Commands are for the owner, the account that scanned the QR code. Someone you [allowed](WEIXIN-PUSH.md#allow-or-deny-other-senders) who sends one gets a short reply saying so; everything else they write goes to the bot.

Start every command with `/` (for example `/status`). Anything without a `/` goes to the bot WeChat is connected to; ask the bot to start work in a repository or to message another session.

| Command | What happens | Equivalent `rove api` |
|---|---|---|
| `status` (`s`, `状态`) | Lists counts and active/waiting sessions | `context` |
| `status <repo>` | Same, filtered to one workspace | `context --repo` |
| `gates` (`decisions`, `决定`) | Lists open decisions waiting on you | `gates` |
| `answer g-12 b [note]` | Answers decision `g-12` with option `b` | `gate-answer --gate g-12 --option b` |
| `answer g-12 - <text>` | Free-text answer on an optioned decision | `gate-answer … --text` |
| `answer g-12 <text>` | Answers a free-text decision | `gate-answer … --text` |
| `clear d-41` | Dismisses an unreported-delivery alert | `attention-dismiss --delivery d-41` |
| `help` (`帮助`) | Prints command list | |

- `<repo>` is a saved workspace's directory name (or full path if ambiguous).
- Long replies split into at most three messages; extra lines are truncated.
