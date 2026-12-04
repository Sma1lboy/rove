# WeChat slash commands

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
