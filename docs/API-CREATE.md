# Create and edit

Verbs for spawning new sessions with `rove api add` and updating their metadata, PR links, checklists, or themes.

## create

- `add --repo PATH|REPO [--repo PATH|REPO …] [--clone] [--allow-fork] [--fork TASK_ID] [--workspace layerfs] [--workspace-on MACHINE] [--sandbox e2b|daytona [--sandbox-size small|medium|large]] [--engine-there] [--parent ID | --no-parent] [--no-worktree [--handoff-from TAB] | --isolate-in LINK] [--title T] [--branch B] [--base-branch B] [--base-for REPO=REF …] [--worktree-name NAME] [--command CMD] [--profile NAME] [--model M] [--effort LEVEL] [--count N | --agents claude:2,codex:1 [--agent-models claude=opus] [--agent-efforts claude=high]] [--status S] [--pin] [--activate] [--no-dispatcher] [--require-report] [--expect-report] [--group-id ID] [--prompt TEXT | --prompt-file PATH | --start | --worktree-only]`: creates one or more sessions (alias `spawn-task`).

Must include one of `--prompt`, `--prompt-file`, `--start`, `--count`, `--agents`, or `--worktree-only` (bare `add` returns `EMPTY_SESSION`).

Key modes and flags:
- `--prompt` / `--prompt-file`: materializes worktree, starts engine, and delivers prompt (persisted as `.task.prompt`).
- `--start`: starts idle engine in `tab-1`; `--worktree-only`: cuts checkout with no engine or sidebar row until used.
- `--count N` / `--agents claude:2,codex:1`: parallel fan-out (max 10) sharing `groupId`.
- When `--base-branch` names a local branch, new Git worktrees try to fetch its upstream (or an existing `origin/<branch>` if untracked). If the fetch fails or exceeds ten seconds, Rove checks the cached ref. Only a strict fast-forward changes the starting commit. Local branches stay untouched, including ahead or diverged branches. Use a commit ID to pin a specific revision.
- Multi-repo: repeat `--repo` (up to 8 local repos); `--base-for REPO=REF` sets per-repo bases.
- `--repo`: accepts local path, subdirectory, or repo id (`owner/name`, `host/owner/name`, URL; `--clone` clones to `~/.rove/repos/`).
- `--fork TASK_ID`: copy-on-write clone of an existing worktree including uncommitted work ([Worktrees](./WORKTREES-FORK.md)).
- `--workspace-on MACHINE` / `--sandbox e2b|daytona` / `--workspace layerfs`: runs agent locally with workspace on another machine (SSH or relay-paired), a shared E2B or Daytona cloud sandbox ([Machines](./MACHINES-SANDBOX.md)), or a LayerFS mount on Linux or macOS 26 or later ([Worktrees](./WORKTREES-LAYERFS.md)). Daytona defaults to a medium sandbox (2 cores, 4 GB RAM, 8 GB disk); `--sandbox-size small|medium|large` changes it. When the GitHub token opt-in is off, the result includes `sandboxNotice` explaining that branches cannot be pushed and how to allow it.
- In a verified local session, `add` in the same repository nests under the caller's top-level session and normally cuts from the caller's branch tip. `--parent ID` picks a parent in any repository. `--no-parent` normally creates a top-level session from the repository default. `--no-dispatcher` only omits the reply address.
- A [bot or its workers](./BOTS-PANEL.md#sessions-a-bot-starts) keep new folders under the bot by default. Inside that bot's home, even `--no-parent` keeps the session under the bot and returns a warning in `.warnings`. It still uses the repository default for a new Git worktree unless you specify a base. In an existing workspace elsewhere, add `--parent "$ROVE_TASK_ID"` to keep a temporary worker or a whole `--count` or `--agents` group under the bot.
- `--no-worktree`: shares parent's directory; add `--handoff-from tab-N` to pass an ~8 KB transcript handoff brief into the new engine.
- `--isolate-in LINK`: cuts worktree inside a top-level symlinked git repo.
- `--worktree-name NAME`: explicit worktree directory segment (refuses collisions with `WORKTREE_NAME_TAKEN`).
- `--require-report` / `--expect-report`: arms delivery reports (`deliveryId`).
- `--id ULID`: the new session's id, chosen by the caller, so it can show the session before the reply comes. With `--count` or `--agents`, one per session, comma-separated; the first also names the group. An id already in use is refused (`TASK_EXISTS`), and it does not go with a child that shares its parent's folder or is cut from its branch.
- `--group-id ID`: records one new session under a group of your choice, for `list`, `collect` and the `--group` selectors.

## edit

- `update [--task-id ID | --task-ids a,b,c | --group GROUPID] [--tab TAB] [--title T] [--branch B] [--parent ID|none] [--project PATH | --no-project] [--command CMD] [--model M] [--effort LEVEL] [--pinned true|false] [--kept true|false] [--connector ID|none] [--require-report on|off] [--auto-fix-ci on|off] [--status S] [--report-branch B] [--report-pr N] [--report-summary TEXT] [--progress TEXT]`: updates one or more session fields (defaults to calling session).
  - `--title` + `--tab`: renames a single tab.
  - `--parent ID|none` (supports `--group`): reparents session and moves its `dispatcher` reply address (`none` promotes to top level, and a repository that was only under a bot becomes a workspace).
  - `--project PATH` / `--no-project`: regroups a top-level session without moving its files or PTYs.
  - `--command` / `--model` / `--effort`: takes effect on next session rebuild (changing engine clears model/effort pins).
  - `--kept`: marks parallel-round winner without archiving siblings.
  - `--connector ID|none`: marks chat-connector session (sorts workspace to bottom).
  - `--auto-fix-ci on|off`: unattended CI fix on failing PRs (max 1 per SHA, 3 total before Inbox alert).
  - `--status`: `backlog`, `in_progress`, `in_review`, `done`, `canceled`, `error`.
  - `--report-*` (requires `--status`): writes worker `.report` claim (separate from observed `.prStatus`).
  - `--progress TEXT`: passive ≤300-char status line shown in `context` (`''` clears).
- `pr-attach --url URL|N [--task-id ID]`: attaches a GitHub PR URL or number to a session (keeps newest 20).
- `todo [--task-id ID] [--add TEXT] [--check ID] [--uncheck ID] [--edit ID --text T] [--remove ID] [--notes TEXT | --clear-notes]`: reads or updates session checklist (`≤100` items, `≤500` chars) and notes (`≤20,000` chars).
- `bot-create --name NAME [--from URL|PATH] [--id ID] [--engine ENGINE] [--model M] [--effort LEVEL] [--look JSON] [--prompt TEXT | --soul-file PATH] [--gate g-N] [--template rove] [--hello TEXT] [--no-hello]`: makes a bot, opens its pinned session and sends its first message, so it greets the owner without a `send`; returns `{ bot, home, taskId, created, greeted }` ([Bots](./BOTS.md)). `bots` *(offline)* lists them. `bot-chat [--id ID] --prompt TEXT | --prompt-file PATH [--title TEXT] [--bring] [--engine ENGINE] [--model M] [--effort LEVEL]` opens another conversation with a bot beside its main chat and returns `{ bot, taskId, link, sent }`. `bot-rename --name NAME [--id ID]` renames a bot across its sidebar row, check-in routine, and `SOUL.md`. Without `--look` the bot gets a face the others do not wear. `bot-look` *(offline)* lists the parts a face is made of and what each bot wears; `bot-look --id BOT --look JSON` changes one.
- `theme-import [--list] [--terminal ghostty|kitty|alacritty|wezterm] [--name NAME] [--force] [--no-switch]` *(offline)*: imports a local terminal color scheme into `~/.rove/themes/` and switches to it unless `--no-switch` ([Themes](./themes.md)).
