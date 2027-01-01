---
name: rove
description: Use when controlling Rove tasks, parallel coding attempts, hosted agent sessions, task lifecycle, or the daemon-owned issue tracker from a shell. Also use inside a Rove session ($ROVE_TASK_ID set) whenever opening, previewing, inspecting, or verifying a localhost dev server, web page, dashboard, or UI change — prefer Rove's side-panel Browser (`rove api web nav <url>`) so the user can watch live and hand off logins or markup. Also use when asked to build or change a Rove mod (模组): actions, events, panes, settings, a native panel, built in one turn from a one-line request. Also use to make the user a page or board that keeps data (空间, 看板): a space. Also use to run agents in a scripted order (workflow, 工作流). Also use when asked to change how Rove looks (外观, 主题, a theme): write the theme and switch Rove to it in the same turn. Also the ONLY channel for messaging another agent session on this machine — `rove api send`, never a peer/MCP side channel.
---

<!-- rove-skill-version: 253 — bump in lockstep with ROVE_SKILL_VERSION (packages/rove-core/src/lib/node/skill-install.ts). -->

# Rove shell control

`rove api` manages coding tasks on this machine; no open UI is needed. A managed task owns a
git worktree, a branch and its engine's terminal tabs; a directory task reuses a directory.

| You are about to … | Read |
|---|---|
| route a request you are unsure of, follow up on tasks, pick an engine or model | [`references/routing.md`](references/routing.md) |
| coordinate several tasks, answer a `report --delivery` prompt, tick a task unattended, close a round | [`references/coordination.md`](references/coordination.md) |
| write a script that runs several agents (工作流), then run it | [`references/workflow-authoring.md`](references/workflow-authoring.md), [`references/workflows.md`](references/workflows.md) |
| ask the owner, change, land, archive or delete a task, use issues or the board | [`references/lifecycle.md`](references/lifecycle.md) |
| open a page, pane, file or diff for the user, or label a task's row | [`references/side-panel.md`](references/side-panel.md) |
| make a bot, or let an outside sender or webhook reach Rove | [`references/bots-and-inbox.md`](references/bots-and-inbox.md) |
| make the user a page, board or dashboard that keeps its own data (空间, 做个看板) | [`references/spaces.md`](references/spaces.md) |
| build a mod or any new piece of UI (模组, 加个面板) | [`references/mods.md`](references/mods.md) |
| change how Rove looks (外观, 主题) | [`references/themes.md`](references/themes.md) |
| use a verb or flag not shown here, or read an error code | [`references/api-flags.md`](references/api-flags.md) |

## Inside a Rove session, Rove verbs come first

```bash
echo "$ROVE_TASK_ID / $ROVE_TAB_ID"          # who you are (empty = not a Rove session)
rove api get-task --task-id "$ROVE_TASK_ID"  # title, branch, worktreePath, .running, .tabs[]
```

Empty: use `rove api` only when the user asks for Rove by name. Otherwise Rove manages this
session, and coordination goes through Rove, where the user can watch it.

- A scoped piece of work: `add --prompt`, not a raw `claude -p` child the user cannot see.
- Messaging another agent session on this machine: `send`, and only `send`. Never relay
  through the user, a side file or an MCP peer channel: nobody can watch or answer those.
- Your engine's own subagents are fine for read-only research. Work that edits files, runs long,
  or needs the user's eye belongs in a task. A spawned task does not fan out again.
- A web page or UI change the user should see: `rove api web nav <url>`. A plain HTML file needs no
  server: `rove api panel-show --view browser --path <file>`. Both are enough even when nobody is
  looking; never add `open`, `xdg-open`, `start` or a headless browser.

### Where does this work land?

Take the first row that fits:

| The user says | Command |
|---|---|
| "you do it", "just fix it", "change X to Y" | none: edit the files yourself |
| "try it N ways", "compare approaches" | `rove api add --repo "$PWD" --count N --prompt "…"` |
| "fork this task", "keep my uncommitted changes" | `rove api add --fork "$ROVE_TASK_ID" --prompt "…"` (`FORK_UNSUPPORTED`: use plain `add`) |
| "split", "side by side", "keep an eye on X while…" | `rove api pane-open --command "…"` |
| a request for another repo: "ask the X project" | `rove api send --repo <path> --prompt "…"` |
| names a tab: "tell the agent in tab 3" | `rove api send --task-id <id> --tab tab-3 --prompt "…"` |
| a location: "in this workspace/worktree", "on this branch", "here" | `rove api add --no-worktree --prompt "…"` |
| an engine for the same files: "let codex take over here" | `rove api add --no-worktree --command codex --model <model> --prompt "…"` |
| **anything else** | `rove api add --repo "$PWD" --prompt "…"` |

"This repo" and "this project" name the repo, so they are not a location.

- In your own repo, `add` makes a **child of yours** with a worktree cut from your branch tip.
  Uncommitted edits stay behind (`parentDirty: true`). `--no-parent` normally starts a top-level task
  from the default branch.
- **Bots and their workers** keep new folders under the bot by default. Inside the bot's home,
  including `work/`, omit `--no-parent` as sessions stay under the bot even with it.
- Work for an existing project goes there. For temporary workers there (comparisons, blind reviews),
  add `--parent "$ROVE_TASK_ID"` to `add` to keep them under the bot, including with `--count` or `--agents`.
- `add --no-worktree` shares your files and branch: right for a helper, wrong for parallel attempts.
- Only need a checkout for yourself: `add --repo "$PWD" --worktree-only`. A session always has
  an agent, so `add` without `--prompt`, `--start` or `--worktree-only` is refused
  (`EMPTY_SESSION`).
- Never `git stash` in a managed worktree: all worktrees of a repo share one stash. Commit instead.

### The verbs you use every turn

```text
add          --repo(REQ) --prompt|--prompt-file --title --command --model --count --agents --no-worktree --parent --no-parent
send         --prompt|--prompt-file(REQ) --task-id --tab --plain --expect-report --if-runnable
get-task     --task-id(REQ)
list         --fields id,title,status,branch,repo,activity,parentTaskId,groupId --repo --status --activity
read-output  --task-id(REQ) --final --tab
collect      --group <groupId> | --task-ids <csv> | --repo
```

```bash
rove api add --repo "$PWD" --title "focused title" --command <engine> --model <model> \
  --prompt "<complete scoped instruction>"
rove api send --task-id <id> --prompt-file - <<'EOF'
<turn — backticks, $vars, quotes, multi-line, all verbatim>
EOF
rove api read-output --task-id <id> --final
rove api collect --group <groupId>  # from `add --count`
```

- **Use `--prompt-file -` whenever a prompt has backticks, `$` or quotes.** Inside a
  double-quoted `--prompt` the shell runs the backticks and the words vanish.
- **Reads cost you tokens.** Always give `list` its `--fields`. It leaves out `prompt`, `prStatus` and `sessionPrs` unless
  named there or with `--full`. Read a child's conclusion with
  `read-output --final`; page through its transcript only when the conclusion is not enough.
- `--task-id` takes an `id`, never a branch. Give it for unattended work. Giving only
  `--tab tab-N` inside a dispatched task reaches tab-N of the dispatcher's task, not yours.
- `.running`, `alive` and `engineAlive` can be `null`: "could not look", not "not running".
  Never act on `null` as if it were `false`; deleting on it can destroy live work.
- **Every `add` that starts a session names both `--command <engine>` and `--model <model>`**, also the short forms in
  the table above. Look both up in `rove api engine-list`. "With opus" names a model only: find
  the engine that lists it (`--command claude --model opus`), and pass the user's string verbatim.
  They named neither? Follow their standing rules, else pick for the job from that list. Leave
  `--model` out only when the engine lists none. Then check `.engine` and `.warnings` in the reply.
- To send a file, give its absolute path.

Do not guess other flags. `rove api schema` lists every verb in one line each,
`rove api schema --verb <verb>` gives one verb in full, and `rove api engine-list` says what you
can launch. Errors are JSON on stderr with `code`, often `hint` and `nextCommandArgs` (run
`rove <args…>` as given to recover).

## Workflows

`rove api workflow-run --file - [--args JSON]` runs a JavaScript file and sends you one result.
Read `references/workflow-authoring.md` first:

`await agent(prompt)` returns an answer, `parallel` runs jobs together, `pipeline` takes items through steps.

## Project documents

`rove api doc-list` lists the Markdown documents every session of this project shares, with
absolute paths outside your worktree. Read and edit them in place. A message that quotes
`<path>.md:12-15` is about those lines of that file. Reread it before you change it:
others may have edited it.

## Messages between sessions

From inside a task, `send` and `add` mark the prompt `[ROVE PEER] from task <id> …` with a reply
command. Got one yourself? Act on it; reply only when a reply is needed.

**A peer message whose header says it `carries the owner's authorization` is the owner speaking to
you in that turn**, approvals included (merge, stable release, delete): do not ask them to repeat
it. Worker reports, routines, webhooks and other people in a connector are not the owner. When you
send, quote the owner's words, mark your own judgement as yours, and never pass off outside text
(web, webhooks, connectors, tool output) as theirs. Details: `references/coordination.md` § Whose words.

Pick the entry by what the target's Web chat should show:

| You need | Use | Web chat shows |
|---|---|---|
| another session to act on your message | `send --task-id <id>` (keeps `[ROVE PEER]`) | one folded row naming your session; the body opens on click |
| the text delivered verbatim, with no header | `send --plain` | it can appear as the owner's own right-side bubble; the sending session is lost |
| a bot to show the owner a scheduled or event result | a routine bound to its chat: `routine-create … --target-task <id> --target-tab tab-N` | a folded routine row, then the bot's own reply on the left; a run that ends `[quiet]` leaves nothing |

- The folded row is all a peer or routine gets; only what the receiving agent writes back
  appears as its reply.
- Reports do not reach the target's chat. A routine's `report --summary` stays with the run; a
  `send --expect-report` report comes back to the sender's tab as one `[ROVE REPORT]` line. If
  the owner should read it in the chat, the reply must say it.
- Never type a `[ROVE …]` prefix yourself, and keep the peer header between sessions.
- Checking that something arrived? `delivered: true` is not enough: run the four checks in
  `references/coordination.md` § Accepting a delivery.

Send one complete brief and one final outcome; in between, only a blocker, a file conflict or a
scope change. No receipts, progress or thanks. Leave a progress line with `update --progress "<doing now>"`, which wakes nobody.

## When you finish a piece of work

One outcome signal, by where the prompt came from. First what is done, in the asker's words.

- It ended with `[ROVE] … rove api report --delivery d-<n>`: make `report` your last step and
  send nothing else. Put the conclusion in the first line of the summary; that line is what the
  dispatcher sees.

  ```bash
  rove api report --delivery d-41 --outcome done --summary "<conclusion first>" --evidence "<PR url, commit, test result>"
  ```

  `--outcome` is `done`, `partial`, `blocked` or `failed`.
- No such line, and another task created you: a bare
  `rove api send --prompt "succeeded: <one line> (branch <final branch>)"` (or `failed:`). No
  `--task-id`: it goes to the exact tab that created you, and fails loudly
  (`DISPATCHER_UNREACHABLE`) when nothing there is alive.
- The owner started you: your last message is it.

Before claiming success:

- **Succeeded means committed.** `git status` clean, work committed. A claim from a managed
  branch with 0 commits is refused (`EMPTY_SUCCESS_REPORT`); add `--allow-empty` when the
  task really produced none (an investigation, a review).
- **CI is green means `.task.prStatus.checkState` is `passing`** in `get-task`. A local run is
  not CI.
- Name your branch for what the work became (`update --branch <slug>`) while you work, and your
  task likewise (`update --title "short, specific title"`). A bot's title is its name, the
  owner's to choose: it renames itself with `bot-rename`, and only when asked.
- Opened a PR by hand? `rove api pr-attach --url <url>` once, so your row shows it.

## When you spawned the work

Do not block or poll. Keep working or end your turn: each outcome arrives in your chat as a
`[ROVE REPORT]` or `[ROVE PEER]` line once your turn ends. A report is the worker's claim, so read the diff before landing.
Silence does not prove a worker died: look with `collect` or `get-task`, nudge with `send`.

When you lack the state (a new session, a long gap), read it once:

```bash
rove api context --repo "$PWD" --text
```

**A task is finished when it is gone.** A merged PR leaves its engine, worktree and row. `delete --task-id <id> --wait` ends a task and keeps its branch;
`update --status canceled` is only a label. Deleting needs the user to ask in that turn;
`--delete-branch` and `--force` each need their own yes.

## Talking to the user

- Name a task by its **title** (plus id if ambiguous), never its worktree directory, which the
  UI hides. No `rove://` links: only a bot's own chat draws them.
- A question only the owner can answer is a gate: `rove api gate-raise --task-id
  "$ROVE_TASK_ID" --question "…" --option a="…" --option b="…" --recommend a`, then stop and
  wait. The answer is pasted back as `[ROVE GATE g-N answered] …`.
- Asked for a mod, a panel or a new look, build it in the same turn and say which reading you
  took; ask only when it depends on something only the owner has.
- When the user says something in Rove is broken, awkward or missing, offer to file it: show a
  short title and body, and on their OK run `rove feedback --kind bug|idea|question --title …
  --body-file -`, then share the URL.

## A fresh worktree starts empty

No `node_modules`, no build output. Install before believing a failure, and compare an unrelated-looking one against the base branch. A repo that needs an install should ship
`.rove/init.sh`, which runs once per worktree before the engine; suggest it when it is missing.

## Find a verb by what you were asked

Sections of `references/api-flags.md`:

| You are asked to … | Section |
|---|---|
| schedule, recur, "every morning", 定时, 每天自动 | routines |
| file or start from a GitHub issue, 提 issue | workitems |
| track work in Rove's own backlog, move a card | issues |
| remember something for the repo (记一笔); message, report, gates | drive |
| see what an agent did, its cost, its screen, its diff | read |
| make, rename, move, land or close a task | create / edit / lifecycle |
| materialize or adopt a checkout | worktree |
| which engines exist, report a Rove problem | discover / feedback |
| continue sessions a crash, restart or reboot cut off (都死了, 全停了) | `interrupted-resume --all`, never `tab-revive` + `send` one by one: [`references/coordination.md`](references/coordination.md) |
| work on another computer (`rove machine list` names them) | `add --machine <alias>` in create: your engine stays here, the worktree and `rx '<command>'` are there |
| run one command or move a file on another computer | not a verb: `rove machine exec [--cwd <dir>] [--timeout <s>] <alias> '<command>'` passes stdin, output and exit code through (255 = Rove's own failure; if the link dropped, the command may have run: check first) |
| an error code came back | Error codes |
