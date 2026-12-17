# Bots

A bot is a standing personal agent on your machine. It keeps its own home folder (`SOUL.md` and `MEMORY.md`) and answers in one pinned Chat session, using the engine and account you already have.

Use a bot for ongoing work like morning summaries, tracking what waits on you, or answering messages. When a request needs code changed, the bot starts a normal Rove session in a worktree and reports the result back.

![A personal bot stores SOUL.md, memory, and skills in its home directory under ~/.rove/bots/, wakes quietly three times a day, answers everyday chat directly, and spawns standard Rove worktree sessions via rove api for code changes](assets/automation/bots-lifecycle.svg)

**New bots start in Bypass permissions**, so they run tools without pausing to ask. Pick another permission mode in the bot's chat and that bot keeps it: when its engine stops and starts again, or a check-in wakes it, it starts in the mode you picked, before it reads the first message. If the choice cannot be saved, the mode does not change and the chat says why. If a saved choice cannot be read, the engine no longer has that mode, or the engine stopped in the middle of a switch, the bot asks before each step; if it cannot do that either, it does not start. This is kept for bots only; other sessions start the way their own command says. A bot that was already running when you updated Rove is protected once its engine has restarted and you have picked the mode again. Read a third-party bot package's `prompt` or `soul` before installing it, because Rove writes it straight into `SOUL.md`.

## Create your first bot

In Rove on the web or desktop, click **Bots** in the sidebar. With no bots yet, or after **New bot**, the page lists the roles: pick one to see a sample chat with it, then **Set up**. **Custom bot** starts from an empty one. **+** on the Bots group in the sidebar opens the same choice as a dialog:

1. Pick what it should do. The list has the ready-made **Rove** bot (it manages your sessions, routines, and connectors), four roles for everyday work (**PR Watch**, **Daily Brief**, **Researcher**, **Reviewer**), and **Something else** for a bot you describe yourself.
2. A role fills in a name and what the bot is for. Change either, or write your own under **Something else**. **Change look** opens the hair and accessory picker.
3. Set it up in the rows under the purpose box. **Engine** picks which engine runs it. **Connectors** shows the GitHub account it can use, and that Lark and WeChat are not connected yet. **Checks in on you** is on: the bot wakes by itself at 10:00, 14:00 and 18:00. Switching it off turns those three daily wake-ups off before the bot exists. It does not stop the greeting the bot sends when created or anything you ask of it later, which use your quota as usual; you can turn them on later under **Routines** in its panel. **Ask before it acts** is off, so the bot runs commands and edits files without asking; its rules tell it to ask before merging, publishing, deleting or messaging. Switch it on to start the bot in **Ask first** instead: from its first step, a step that needs permission (running a command, changing a file) waits in its chat for you to allow or deny it. Which steps ask is up to the engine, and reading usually does not. The choice is saved with the bot before its session exists, so it holds from the first start and after a restart; if the engine cannot be switched to asking, it does not start. Change the mode later under the chat box. A Rove on that computer too old for this creates nothing and says so. Creating a bot changes nothing for the bots you already have, and connects nothing: Lark and WeChat stay off until you connect one to it.
4. Click **Create**. The bot opens its chat, says in a line or two what it will do, and offers two or three first jobs as a card. Pick one.

Leave **What it is for** empty and the bot asks instead: it guesses its job from its name, asks how it should talk to you and what it must never do, writes your answers into `SOUL.md`, and asks whether it is right. The **Purpose** line above that question says **open to read what it wrote** and opens to those words, on a phone too; on a wide window the file also opens beside the chat. Opening either sends nothing and approves nothing. After a change the line reads **changed in part** and shows only what that change wrote; the whole file is under `SOUL.md` in the Bot panel. A write that failed reads **not saved**. Choose **Change something** and say what to change; it rewrites the file and asks again until you choose **Looks right**.

### Reuse a purpose as your own role

When a bot's purpose is worth using again in another project, keep it as a role: open the bot's row menu and choose **Save as role…**, or click **Save as my role** under the purpose box in **New bot** once you have written or changed the text. Your roles are listed first in **New bot** under **Your roles**, newest first, three at a time with **Show all** for the rest; the pencil beside one edits or removes it. With roles saved, **Something else** moves to the top of **More ways to start**.

**A role keeps a name and the purpose text, and nothing else.** **Save as role…** reads only the `## What I am for` part of the bot's `SOUL.md` (or the same part under a Chinese heading such as `## 我是做什么的`) and shows it for you to edit before anything is saved. If that part is not there, nothing is copied and you write the text yourself. The bot's memory, chats, files, connectors, routines, look and settings are never read into a role, so delete anything in the text that belongs to one project.

A bot started from a role gets that purpose, a name no bot of yours has (`Notes 2` when `Notes` is taken), the look its row showed in **Your roles** (hair and colour no bot of yours and no other role has), and the same defaults as any new bot: empty memory, its own check-ins, no connectors. Saving, editing or removing a role runs no engine and changes no bot, including the bots made from it.

Roles are stored in `~/.rove/bots/.roles.json`, up to 12. If that file cannot be read, **New bot** says so, lists none, and refuses to save until the file is fixed or moved away, so an unreadable file is never replaced with an empty one.

Choose **Engine** before creating a bot. The dialog offers ready [headless engines](./BOTS-ENGINES.md) and selects Claude Code when it is available.

From a shell:

```bash
rove bot create "Scout" --prompt "Each morning, tell me which of my pull requests need me."
```

That creates `~/.rove/bots/scout/`, writes the prompt into its `SOUL.md`, opens its pinned session, and sends its first message. It prints the session's task id. Leave out `--prompt` and the bot asks what it is for.

Talk to a bot from its Chat tab or from a shell:

```bash
rove api send --task-id <task-id> --prompt "what is waiting on me today?"
```

On a phone, refreshing the page while you are in a bot's chat or a group keeps you in that chat with what you had typed. If you went back to the list yourself, a refresh stays on the list, and **Recent** at the top opens the chat you were last in, bot or group. A bot or group that is gone since then is not reopened: you land on the list. A dissolved group shows the message you had not sent, with **Copy**, and no longer its old messages.

If you scroll up in a bot's chat to read earlier messages and then open another session, coming back puts you on the message you were reading. A reply that arrived meanwhile does not move you: the **Latest** button reads **New messages** until you press it or scroll down. From the newest message the chat follows new replies as before.

## Ask a bot to make a bot

In any bot's chat, say what you want: "make me a bot that sums up my GitHub notifications every morning". The bot asks what it still needs to know, drafts the new bot's `SOUL.md` beside the chat, and shows a card. Choose **Create it** and the new bot appears in the Bots list and says hello in its own chat.

A bot cannot create another bot without that approval, and each approval makes one bot.

Ask for a team the same way: "在 Rove 里起这几个 bot" with a post, product or repository that describes the roles. The bot makes one Rove bot per role, not a worker or one bot playing every role, and reuses a bot you already have for a role it already does. It lists the roles once, then shows each draft with its own **Create it** card, lead first. Each draft says whom that bot reports to. After the last one it tells you the whole team and how they report. The post is only a source for the roles. The bot does not download or run the project to make the team.

## Install from a package

A bot package is a single JSON file (`https://` URL or local path) with `name`, optional `id`, and optional `prompt` or `soul`:

```json
{ "name": "Scout", "id": "scout", "prompt": "Each morning, tell me which of my pull requests need me." }
```

```bash
rove bot install https://example.com/scout.json
```

`prompt` is written into `SOUL.md` under "What I am for". `soul` is a whole `SOUL.md` (up to 8,000 characters) and wins over `prompt`. Extra fields are ignored. To bring over an assistant from another tool, put its instructions in `prompt` and install the file.

A package can also bring routines and say what it needs:

```json
{
  "routines": [
    { "name": "Review queue", "schedule": "*/15 * * * *", "prompt": "Look at PRs waiting on my review.", "precheck": "gh search prs --review-requested=@me --state=open | grep -q ." },
    { "name": "CI broke", "events": ["ci_failed"], "eventFilter": { "branch": "main" }, "prompt": "Say what broke and who touched it last." },
    { "name": "Site down", "schedule": "*/5 * * * *", "prompt": "The site stopped answering. Find out why.", "precheck": "./check-site.sh", "fireOn": "break" }
  ],
  "requires": { "connectors": ["github"], "mods": ["issues"], "cli": ["gh"] }
}
```

- `routines` (up to 5): each becomes a routine named `<bot name>: <name>` that sends `prompt` into the bot's chat. It fires on the cron `schedule`, on `events`, or both, and needs at least one ([Routines](ROUTINES.md)):
  - `events` lists event kinds, the same as `routine-create --event`: `ci_failed`, `pr_review_requested`, `issue_opened`, `webhook`, `local`. `ci_failed` and `pr_review_requested` are polled across your GitHub account through `gh`. `issue_opened` and `webhook` get a webhook secret, which `rove api routine-list` shows. `eventFilter` (`{ branch?, name?, action? }`) narrows them like `--event-branch`, `--event-name` and `--event-action`.
  - A `precheck` command that exits non-zero skips that run. `fireOn` (`pass`, the default, or `change`, `recover`, `break`) works like `--precheck-fire-on` and needs a `precheck`.
  - The precheck runs in the bot's home, `~/.rove/bots/<id>/`, and `$ROVE_ROUTINE_DIR` names it, so it still works when the bot is installed with another `--id`. The prompt arrives in the bot's own session, which already works in that folder.
  - You can pause or delete them in Routines, and deleting the bot deletes them.
- `requires`: `connectors` (`github`, `lark`, `weixin`), `mods` (mod ids) and `cli` (commands on `PATH`) are checked before anything is made. If one is missing, the install stops with `BOT_REQUIREMENTS_MISSING` and says how to set it up.

A precheck runs on your machine on every firing, so read it before you install a package you did not write.

## Commands

```bash
rove bot create NAME [--prompt TEXT | --soul-file PATH] [--hello TEXT] [--id ID]
                     [--engine ENGINE] [--model MODEL] [--look JSON] [--no-hello] [--json]
rove bot install URL|PATH [--id ID] [--engine ENGINE] [--no-hello] [--json]
rove bot list [--json]
rove bot show ID [--json]
rove bot open ID [--json]
rove bot set ID --model MODEL [--json]
rove bot pause ID | resume ID
```

- `NAME` accepts any language. `ID` defaults to a lowercase ASCII slug of `NAME` (or `bot-<hex>` when `NAME` has no ASCII letters).
- `--engine` takes `claude`, `codex`, or `antigravity`.
- `--hello "…"` gives the bot a first thing to do. `--no-hello` sends nothing and waits for your first message. `--soul-file PATH` supplies the whole `SOUL.md`.
- `open` prints the bot's task id and recreates the pinned session if it was deleted.
- `set --model` runs the bot on that model from now on. A running conversation switches at once.
- `--model` is not checked against a list, so a model the engine cannot use fails on the bot's next turn. In the web chat the failed turn says so under your message, with a model picker and a Send again button. Send again sends that one message and leaves what you are typing alone. Nothing is sent again by itself, and Rove never switches engine for you.
- `pause` marks the bot paused in `list`; messages you send directly still go through.
- Agents and scripts can use `rove api bot-create` and `rove api bots` ([Create](API-CREATE.md)).
- An outside script or agent can message a bot through a Webhooks channel bound to it ([Routines → the inbox](ROUTINES-INBOX.md#send-a-channel-to-a-bot)).

## In this section

- [Group chats](BOTS-GROUPS.md)
- [Cards in the chat](BOTS-CARDS.md)
- [Headless engines and endpoints](BOTS-ENGINES.md)
- [Web sidebar, faces, and Bot panel](BOTS-PANEL.md)
- [Check-ins and home files](BOTS-CHECKINS.md)
- [Rename, hide, or delete a bot](BOTS-MANAGE.md)

## See also

- [WeChat](WEIXIN.md) and [Lark](LARK.md): each chat app is one bot's way in
- [Routines](ROUTINES.md): schedule prompts on a cron or event
