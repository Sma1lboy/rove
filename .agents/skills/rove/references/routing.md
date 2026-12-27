# Routing work: words, places, engines

What each Rove word means, how to call the verbs you use most, and how to pick an engine.

## Vocabulary

| Term | What it is | Isolation it gives | Users also say |
|---|---|---|---|
| **Task** | one tracked workspace record — managed worktree or existing directory | managed Tasks own files + branch; directory Tasks reuse files | "a task", "a new one", "a separate attempt" |
| **Worktree** | the isolated git working tree a managed Task owns (`.task.worktreePath`) — a filesystem address, never shown in the UI | — | "workspace", "this checkout", "this branch", "here" |
| **Terminal Tab** | one engine, shell, command, or content surface inside a Task | an engine tab has its own conversation, but every tab uses the SAME Task files | "tab", "chattab", "another chat", "a second agent on this" |
| **Split** | the tree that divides ONE Terminal Tab into several regions (the `pane-open` verb's unit; a leaf is not called a pane) | none — same session's screen, same files | "split it", "side by side", "put the logs next to it" |

Two of those colloquialisms are traps, so read them as INTENT, not as
product terms: in Rove's own vocabulary **Workspace** is the center Terminal
Tab region of the UI (CONTEXT.md), not a checkout, and **ChatTab** is
retired vocabulary for Terminal Tab. A user saying "in this workspace" means
the worktree they are looking at — answer the intent, keep writing the real
term.

A Task is ONE engine conversation. Another conversation is a **child task**
shown under it. Isolation drops at every level down:

```text
new Task            → `add`: own worktree + own branch   (parallel work can't collide)
child, shared dir   → `add --no-worktree`: own engine session, SAME files (a helper in the same checkout)
new Split           → same session's screen, one tab divided (a monitor beside the work)
```

Inside a Rove session `add` makes a **child of yours**: it shows under your
top-level task and its worktree is cut from your CURRENT branch tip, so it
builds on what you committed (uncommitted edits do not come along —
`parentDirty: true` in the reply says you had some; commit first if the child
needs them). Another `--repo` normally stays top level. `--parent ID` picks a
parent in any repo. `--no-parent` normally makes a top-level task from the repo default.

**From a bot or any session under it**

- Inside that bot's home, including `work/`, omit `--no-parent`. Even with it, the
  session stays under the bot and Rove explains why in `.warnings`. An older
  top-level session in that folder does not change where new workers go.
- Elsewhere a new folder stays under the bot by default. Work for an existing
  sidebar project goes there. For temporary workers in that project, such as
  blind reviews, use `add --repo <path> --parent "$ROVE_TASK_ID"`. This also
  works for a whole `--count` or `--agents` group. Replies come back to you.
- To bring a small experiment back under the bot, use `update --task-id <id>
  --parent "$ROVE_TASK_ID"` only for sessions you started or the owner named.
  To give one its own workspace, use `update --task-id <id> --parent none` or
  **Move out to its own workspace** in its row menu. Respect that choice.

Nesting and handoff are separate choices. `--handoff-from tab-N` (with
`--no-worktree`) hands that tab's conversation to the child; the reply address
(on by default, `--no-dispatcher` off) lets its bare `send` report back to you.

Only need a separate checkout to edit in yourself? `add --repo "$PWD"
--worktree-only` cuts the worktree (`worktreePath` in the reply) and starts no
engine. It is not a session, so nothing lists it under you until you `send` it
work. Delete it when you are done.

A session is an agent, so a task always has one: an `add` without
`--prompt`, `--start` or `--worktree-only` is refused (`EMPTY_SESSION`), from
a session or a plain shell alike. Never `add --start` and `ensure-worktree`
just to get a directory: that is a session nobody works in. Several sessions may share one worktree
(`add --no-worktree`); a worktree with no session is `--worktree-only`.

The distinction that decides every routing call: **a shared child uses the
parent's worktree and branch; only a new task (`add`) gets its own.**
Two conversations in one directory edit the same files, so they can collide —
that is a feature when the user wants a helper in the same checkout, and a
bug when they wanted parallel attempts. A split isolates nothing at all: it
is a layout, for watching something (logs, `btop`, a test loop) next to the
work — never the answer to "do this work".

One boundary the isolation model does NOT cover: **never `git stash` in a
managed worktree.** The stash stack lives in the repo's common dir
(`.git/refs/stash`) and is shared by every linked worktree — two tasks that
stash in parallel can pop or drop each other's work. Commit instead; a
commit is per-branch and isolates exactly the way the model promises.

## Know where you are before you route

```bash
echo "$ROVE_TASK_ID / $ROVE_TAB_ID"          # who you are (empty = not a Rove session)
rove api get-task --task-id "$ROVE_TASK_ID"  # .task.title, .task.branch, .task.id, .running, .tabs[]
                                             # .task.worktreePath too — only if you are about to read/write its files
```

`get-task` is the per-task read that answers "what is my worktree, my
branch, and which sibling tabs exist" — `.tabs[]` carries each tab's `id`, `kind`,
`vendor`, `liveVendor`, `lastTitle` and `alive`, which is exactly the target list for
`send --tab`. A tab flagged `unregistered: true` is a live session the tab
snapshot lost; it is addressable like any other.

Once you know what the conversation is about, retitle your own task so the user can tell it from its siblings: `rove api update --title "short, specific title"` (no `--task-id` needed — it defaults to your task). Not if you are a bot (your `AGENTS.md` says so): a bot's title is its name, the owner's to choose, and the call is refused with `BOT_RENAME_REFUSED`. When the owner asks a bot to name or rename itself, it runs `rove api bot-rename --name NAME`.

## Refer to a task the way the user sees it

The sidebar row is the task's **title**; the line under it is its **branch**.
Nothing in Rove's UI ever renders `worktreePath`, so the directory name in it
(`~/.rove/worktrees/<repo>/marlin`) is a filesystem address the daemon picked
from an animal pool — the user has never read that word and cannot find it on
screen. **Never name a task by its directory** to a user or in a report.

Use the **title** when a human reads it, the **task id** (or its last six
characters) when you need it to be unique, and both when you need both:

- ❌ `marlin opened a PR` · `landed in zorilla` · `see mammoth's branch`
- ✅ `"Skill version guard…" (task …CWWA) opened PR #972`
- ✅ `succeeded: guard now fails the build (branch fix/skill-version-bump)`

`worktreePath` earns a mention only when the sentence is about files on disk —
`cd`, a path in a command, a file you edited.

## Common operations

```bash
# Create one task and start its first engine turn.
rove api add --repo "$PWD" --title "focused title" --command claude --model opus \
  --prompt "<complete scoped instruction>"

# Parallel attempts of the same prompt (hard cap 10; prefer 3-4).
rove api add --repo "$PWD" --count 3 --command <engine> --model <model> --prompt "<prompt>"
rove api add --repo "$PWD" --agents claude:2,codex:1 \
  --agent-models "claude=<model>,codex=<model>" --prompt "<prompt>"
# Outside the bot's home, start an unrelated top-level task from the repo default.
rove api add --repo "$PWD" --no-parent --command <engine> --model <model> --prompt "<prompt>"
# A child that SHARES this task's directory (same files; read-only parallel work):
rove api add --no-worktree --command codex --model <model> --prompt "<prompt>"

# Follow up. Use an explicit id for unattended work; the active task can drift.
# From inside a Rove task this auto-prefixes [ROVE PEER] provenance
# (sender, the owner's authorization, reply command) — `add --prompt` wears it too, so a dispatched
# task's opening brief carries its reply address; --plain sends verbatim
# without it, so the text can appear as the owner's own message in Web chat.
#
# A prompt with backticks, $vars, or quotes goes through --prompt-file, never
# a double-quoted --prompt: in double quotes `rove api send …` is command
# substitution — the shell RUNS it and ships its output, and the words vanish.
# Single quotes block $ROVE_TASK_ID too, so there is no quoting that fits both.
rove api send --task-id <id> --prompt "<complete next turn>"      # plain text only
rove api send --task-id <id> --prompt-file - <<'EOF'              # anything else
<turn — backticks, $vars, quotes, multi-line, all verbatim>
EOF

# Reply home: no --task-id inside a dispatched task = the dispatcher's tab.
# Not when your prompt ended with a `report --delivery` footer: `report` is then the only signal.
rove api send --prompt "succeeded: <one line> (branch <final branch>)"

# A task can hold several Terminal Tabs. `get-task` lists ONE task's tabs (the
# usual read before addressing one); `inspect` is the wider diagnostic — every
# task's snapshot plus daemon activity and live pty sessions.
rove api inspect --task-id <id>

# Where is a task's dev server? Ports its processes listen on, with a url.
# `--all` tags every listener on this machine with its owning task.
rove api ports --task-id <id>

# Unresolved review threads on the task's PR, each with path + line, to work
# through review feedback. `unavailable` = gh could not be asked, not "none".
rove api review-comments --task-id <id>
rove api send --task-id <id> --tab tab-3 --prompt "<turn>"  # exact alive tab
rove api send --repo <path> --prompt "<turn>"                # another project: a new session in its checkout
rove api add --parent <id> --no-worktree --command <engine> --model <model> --prompt "<turn>"  # shared child; reply taskId != <id> if a child was made
# Same directory, DIFFERENT agent (the TUI's ctrl+e pick); the parent's engine stays.
rove api add --parent <id> --no-worktree --command codex --model <model> --prompt "<turn>"

rove api get-task --task-id <id>
# One read for the whole round — the groupId `add --count` returned. Never
# hand-copy N task ids across turns: collect by group. Lost the groupId? Any
# sibling task's `groupId` recovers it (`list --fields id,title,groupId`).
rove api collect --group <groupId> --pretty
rove api list --fields id,title,status,branch
# What a finished child concluded: its last message only, not the transcript.
rove api read-output --task-id <id> --final
```

`.running` is `true` / `false` / `null`. It means an ENGINE PROCESS is alive
in one of the task's engine tabs — a live shell, command, or content tab alone
does not count, and neither does an engine tab whose engine exited (the PTY
survives it as a login shell; each tab reports that as `engineAlive`). `null`
means the pty host could not be asked: "couldn't look", NOT "nothing is
running". **Never act on `null` as if it were `false`** — deleting a task on it
destroys a worktree that may hold live work. It is process truth, not
progress: a task whose work is merged and whose worker has signed off still
reads `true` until somebody deletes it (see `coordination.md`).
Omitting BOTH `--task-id` and `--tab` inside a task that has a dispatcher
targets that dispatcher's tab (a bare `send` is the reply). Inside a task with
no dispatcher it is refused (`NO_REPLY_ADDRESS`): name the target. Only
outside a Rove session is the target the active task. Omitting only `--tab` targets a live engine tab
(`tab-1` first, then any surviving engine tab). **Trap: omitting only
`--task-id` while giving `--tab tab-N` inside a dispatched task delivers to
`tab-N` of the DISPATCHER's task** — the dispatcher's id fills in for
`--task-id`, but an explicit `--tab` is kept, so your `send --tab tab-3`
lands in the middle of another session's tab-3, not yours. Target your own
task's tab with `--task-id "$ROVE_TASK_ID" --tab tab-N`. Only when the task
has NO live session at all does `send`
auto-start the canonical engine in the task's worktree (`started: true` in
the result marks that fresh session). If live tabs exist but none resolves
as an engine, it refuses with `NO_ENGINE_TAB` — address one with `--tab
tab-N` or start one with `add --no-worktree`; it never silently spawns a duplicate
engine. Its `hint` names `pty-list` — the live-PTY read (key, alive, pid,
command); use it when `.tabs[]` and reality disagree.

## Choosing the engine and model (`--command`, `--model`)

Rove picks an engine by COMMAND, not by a vendor name. `--command` on `add`
(and `send --replace`) takes either an engine id from `rove api engine-list`
(`claude`, `codex`, …, plus any preset the user registered) or a full command
line Rove runs verbatim:

```bash
rove api engine-list --pretty                      # ids + the RAW command each runs
rove api add --repo "$PWD" --command "codex --search" --model <model> --prompt "…"
```

**Nothing validates an engine's flags — that is your job.** Before dispatching
an unfamiliar engine or an unfamiliar flag, probe it yourself (`<cmd> --help`,
`<cmd> --version`) and only then compose the command. A bad command line
starts a session that dies or ignores you; Rove will not catch it for you.

**Name the engine AND the model on every `add`.** Look both up in
`engine-list` first: your own model knowledge is training-data stale, and ids
you have never heard of are routinely valid.

- **The user named a model:** find the engine that lists it and pass both. A
  model alone goes to the default engine, which may be another one; `add` then
  refuses with `BAD_MODEL`, and its `nextCommandArgs` names the right engine.
  Pass their string VERBATIM; never "correct" an unfamiliar id to one you know.
- **The user named only an engine, or nothing:** follow their standing rules
  (AGENTS.md, CLAUDE.md, what they said earlier). With none, pick for the job
  from `engine-list`, never from memory.
- **The engine lists no models (`models: null`):** pass `--command` alone.
- **Check the reply:** `.engine` is what really launched, `.warnings` says when
  the model looks like another vendor's.

```bash
rove api add --repo "$PWD" --command claude --model opus --prompt "…"   # "do it with opus"
# `--model` is gated per engine (BAD_MODEL when the engine has no model flag);
# `engine-list` prints each engine's `models` as suggestions, never a closed set.
```

`engine-list`'s `protocol` field says how much Rove understands about an entry —
`generic` means it launches fine but Rove reads no history and pre-answers no
trust dialog.
