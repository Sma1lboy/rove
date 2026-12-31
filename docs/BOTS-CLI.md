# Bot commands

`rove bot` creates, lists and changes [bots](BOTS.md) from a shell. Start with one command:

```bash
rove bot create "Scout" --prompt "Each morning, tell me which of my pull requests need me."
```

## All commands

```bash
rove bot create NAME [--prompt TEXT | --soul-file PATH] [--hello TEXT] [--id ID]
                     [--engine ENGINE] [--model MODEL] [--effort LEVEL] [--look JSON] [--no-hello] [--json]
rove bot install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot set ID --description TEXT [--json]
rove bot set ID [--model MODEL] [--effort LEVEL] [--json]
rove bot pause ID | resume ID
rove bot due ID [--json]
```

- `ID` defaults to a lowercase ASCII slug of `NAME`. `--engine` takes `claude`, `codex`, or `antigravity`.
- `--hello "…"` gives the bot a first thing to do; `--no-hello` waits for your first message.
- `install` creates a bot from a [bot package](BOTS-PACKAGES.md).
- `list` shows, in this order: id, name, `active` or `paused`, session id, state, how long ago the chat last moved, and the [description](BOTS-MANAGE.md#description). State is `idle`, `working`, `waiting` (it needs you, or a session it started does), `paused` or `error`, and `-` when the daemon is not running. A narrow terminal cuts the description. Scripts should read `--json`.
- `set --description` writes the description yourself; an empty text gives it back to the bot.
- `set --model` is not checked against a list. A model the engine cannot use fails on the bot's next turn.
- `set --effort` takes one of the engine's [levels](ENGINES-EFFORT.md#effort-levels). A running Codex bot uses it from its next turn, a Claude bot from its next start. Antigravity bots have no effort setting.
- `pause` marks the bot paused in `list`; messages you send directly still go through.
- `due` says whether to bring up [unfinished things](BOTS-CHECKINS.md#things-you-left-unfinished) now, and exits 3 when not. Rove runs it before it wakes the bot.
- Scripts can use `rove api bot-create` ([Create](API-CREATE.md)) or a [Webhooks channel bound to the bot](ROUTINES-INBOX-BOTS.md).

## See also

- [Bots](BOTS.md)
- [Rename, hide, or delete a bot](BOTS-MANAGE.md)
- [Bot packages](BOTS-PACKAGES.md)
