# Bots

A bot is a standing personal agent on your machine. It keeps its own home folder (`SOUL.md` and `MEMORY.md`) and answers in one pinned Chat session, using the engine and account you already have.

Use a bot for ongoing work like morning summaries, tracking what waits on you, or answering messages. When a request needs code changed, the bot starts a normal Rove session in a worktree and reports the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

**New bots start in Bypass permissions**, so they run tools without pausing to ask. Read a third-party bot package's `prompt` before installing it, because Rove writes that prompt straight into `SOUL.md`.

## Create your first bot

In Rove on the web or desktop, click **Bots** in the sidebar (or **+** on the Bots group):

1. The first time, Rove offers the ready-made **Rove** bot, which manages your sessions, routines, and connectors. Click **Add**, or click **Make a different one** to name your own.
2. Rove opens the bot's pinned session and the bot speaks first, asking what you want help with.
3. Pick an option or type your own answer. The bot writes it into `SOUL.md`.

Adding a bot in the web dialog uses Claude Code by default and requires `claude` installed on the machine.

From a shell, create a bot with any supported headless engine (`claude`, `codex`, or `antigravity`):

```bash
rove bot create "Butler"
```

This creates `~/.rove/bots/butler/`, opens its pinned session, sends its greeting, and prints the session's task id. Pass `--no-hello` to skip the greeting and wait for your first message.

Talk to a bot from its Chat tab or from a shell:

```bash
rove api send --task-id <task-id> --prompt "what is waiting on me today?"
```

## Install from a package

A bot package is a single JSON file (`https://` URL or local path) with `name`, optional `id`, and optional `prompt`:

```json
{ "name": "Scout", "id": "scout", "prompt": "Each morning, tell me which of my pull requests need me." }
```

```bash
rove bot install https://example.com/scout.json
```

`prompt` is written into `SOUL.md` under "What I am for". Extra fields (such as a description or avatar for a directory page) are ignored. To bring over an assistant from another tool, put its instructions in `prompt` and install the file.

## Commands

```bash
rove bot create NAME [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot pause ID | resume ID
```

- `NAME` accepts any language. `ID` defaults to a lowercase ASCII slug of `NAME` (or `bot-<hex>` when `NAME` has no ASCII letters).
- `open` prints the bot's task id and recreates the pinned session if it was deleted.
- `pause` marks the bot paused in `list`; messages you send directly still go through.
- Agents and scripts can use `rove api bot-create` (`--name`, `--from`, `--template rove`, `--prompt`, `--hello`, `--no-hello`, `--engine`) and `rove api bots`.

## In this section

- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md)
- [Check-ins and home files](BOTS-CHECKINS.md)

## See also

- [WeChat](WEIXIN.md) and [Lark](LARK.md): route chat messages to a bot
- [Routines](ROUTINES.md): schedule prompts on a cron or event
