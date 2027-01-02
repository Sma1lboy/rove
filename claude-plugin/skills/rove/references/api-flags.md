# `rove api` flag reference

Every verb and flag, so you don't pay a `schema` round-trip to look one up.
SKILL.md covers the verbs you need for routing and lifecycle; this file is the
full surface, including the groups SKILL.md deliberately leaves out
(routines, GitHub work items, telemetry reads, field notes).

Authoritative source is still the binary — `rove api schema --verb <name>` or
`rove api <verb> --help`. Read that when this file and a rejection disagree;
the CLI is what ships.

Every fenced block below is GENERATED from the same verb specs `schema`
serves (`bun scripts/gen-skill-api-flags.ts`); the prose between them is
written by hand. Notation: `(REQ)` required, `(x)` the default when the flag is
omitted, `{a|b}` the allowed values, `--a|--b` two spellings of one choice.

Global: `--pretty` (readable JSON), `--help` (usage, exit).
Every `--repo` resolves relative paths against `$PWD` and wants the git toplevel.

## The hot path

These five carry almost all traffic. Nothing here should ever need `schema`.

```text
add     --repo(REQ) --prompt|--prompt-file --title --command --count --agents
        --branch --base-branch --status --pin --activate
send    --prompt|--prompt-file(REQ) --task-id --tab --command --plain --allow-empty
get-task --task-id(REQ)
list    (no flags)
collect --task-ids <csv> | --group | --repo
```

Four flag names that have actually been guessed wrong here, and what they are:

| Guessed | Real |
|---|---|
| `add --vendor` | `add --command` (engine id or full command line) |
| `read-output --task` | `read-output --task-id` |
| `dispatch --text` | `dispatch --prompt` (`--text` belongs to `note`) |
| `issue-list --state` | `issue-list --status` (comma list: `open,doing`) |

`--count`/`--agents` require `--prompt`. `--branch` is single-task only.
`send --command` only goes with `--replace`; a new conversation is `add --no-worktree`.

## Retired — these no longer exist

| Gone | Now |
|---|---|
| `fan-out` | `add --count N` / `add --agents claude:2,codex:1` |
| `task-list` | `list` |
| `send-tab` | `send --tab tab-N` |
| `set-vendor` | `update --command` (an engine id from `engine-list`, or a full command line) |
| `rename` | `update --title` (`update --tab tab-N --title` for a tab) |
| `set-branch` / `set-command` / `set-model` | `update --branch` / `--command` / `--model` |
| `set-effort --level` | `update --effort` |
| `set-status` | `update --status` (+ `--report-*`) |
| `pin` | `update --pinned true\|false` |
| `issue-set-status` | `issue-update --status` |
| `routine-set-enabled` | `routine-update --enabled true\|false` |

Seeing one of these in guidance means that guidance predates the rename —
`rove api schema` is the tiebreak.

`$ROVE_TASK_ID` / `$ROVE_TAB_ID` are NOT retired: they are still exported into
every engine tab as aliases of `$ROVE_TASK_ID` / `$ROVE_TAB_ID`, and parts of
the daemon still read the `ROVE_` spelling. Write the `ROVE_` names; expect to
see both.

## read

<!-- generated:begin read -->
```text
list                --repo --status <S1,S2> --activity <A1,A2> --archived --full
                    --fields <F1,F2>
get-task            --task-id(REQ)
pty-list            (none)
collect             --task-ids <a,b,c> --group --repo
context             --repo --limit(20) --text
digest              --repo --since-days(7)
agent-turns         --task-id --repo --since-days(7) --limit(200)
inspect             --task-id
read-output         --task-id --tab --session --source{auto|history|terminal}(auto)
                    --cursor --final --limit
queue-list          --task-id
search              --query(REQ) --repo --limit(20)
watch               --task-ids <a,b,c> --group --until(REQ) <STATE[,STATE]> --timeout
ports               --task-id --all
viewers             --task-id
review-comments     --task-id(REQ)
worktree-files      --task-id(REQ) --dir --ignored
worktree-file       --task-id(REQ) --path(REQ)
worktree-file-part  --task-id(REQ) --path(REQ) --offset --length
worktree-search     --task-id(REQ) --query(REQ) --match-case --whole-word --regex --dir
worktree-text       --task-id(REQ) --path(REQ) --known --from
                    --encoding{utf-8|gb18030|big5|shift_jis|euc-kr|windows-1252|utf-16le|utf-16be}
worktree-diff       --task-id(REQ)
worktree-diff-file  --task-id(REQ) --path(REQ) --scope{branch|working|task|turn}(REQ)
                    --turn --base --ignore-whitespace
worktree-refs       --task-id(REQ)
doc-list            --task-id
deliveries          --task-id --since-days --limit
should-run          --task-id(REQ) --tab
outcomes            --repo --task-id --verdict{PASS|WARN|BLOCK|SKIPPED} --writer
                    --verifier --limit(50)
integrate           --repo --task-ids <a,b,c> --group --base --check --timeout(180)
                    --limit(12)
gates               --repo --task-id --status{open|answered|withdrawn|all}(open)
page-list           --task-id
space-list          (none)
space-check         --space(REQ)
space-get           --space(REQ) --key
space-versions      --space(REQ)
bots                (none)
group-info          (none)
group-history       --before --limit --thread
group-search        --query(REQ) --before
group-board         (none)
group-tasks         (none)
memory              --topic
github-status       (none)
```
<!-- generated:end -->

`get-task` is the read before `send --tab` — one task plus its `.tabs[]`.
`collect` is the comparison snapshot across tasks: pass `--group <groupId>`
(what `add --count` returned), a `--task-ids` csv, or a `--repo`; `inspect` is
the wider diagnostic — daemon activity, a pty walk, and every tab snapshot.

`deliveries --task-id` is the task's report log, newest first: for each armed
prompt its `status` (`awaiting`, `reported`, `missing`, `skipped`), the report
(`outcome`, `summary`, `evidence`, `next`) or why it went missing (`cause`,
`note`; a `missing` row also carries `dismissedAt` once the owner dismissed it).
A `skipped` row is a tick `send --if-runnable` refused: `skipped` is
the verdict (`reason`, `detail`, `until`, `gateIds`) and `repeats` counts the
identical refusals (same tab, same reason) that one row stands for. A loop that
wakes a task reads `deliveries --task-id <id> --limit 5` for what the last ticks
did, instead of a growing notes file. Without `--task-id` one call covers every
session (archived too; each row has its `taskId`): use it instead of asking
session by session. `--since-days N` keeps the recent rows, for one task or all;
both add `total` and `truncated`. 50 rows are kept per session.

`pty-list` is what `NO_ENGINE_TAB`'s hint points at: when `.tabs[]` and reality
disagree, it is the ground truth for what is actually alive — key, alive, pid,
command, OSC title.

`read-output` opens on the NEWEST page: the last `--limit` messages (history,
default 40, max 50) or terminal lines (default 40, max 200). Its `cursor` pages
forward and, once caught up, is the poll point — re-read with it to get only
what the session wrote since (`watch` tells you when). `olderCursor` pages back
through history. `--tab tab-N` reads that tab's own conversation when it is an
engine tab with a pinned session, else its terminal. A cursor is pinned to one
source/session/tab; a moved target returns `SOURCE_CHANGED` rather than
silently paging something else.

`digest` and `agent-turns` are the measurement reads — `digest` aggregates
recent task + routine activity and what each merged session cost (`outcomes`),
`agent-turns` is per-turn telemetry (vendor, model, timings, tokens, usd). Reach for them when a workflow question
needs numbers, not when you want to know what a task is doing.

## drive

<!-- generated:begin drive -->
```text
send                 --task-id --repo --prompt|--prompt-file --tab --replace
                     --reviewed-handoff --command --model --effort --respawn --plain --ask
                     --allow-empty --expect-report --if-runnable --queue --interrupt
dispatch             --task-id(REQ) --prompt|--prompt-file(REQ) --tab
interrupt            --task-id --task-ids <a,b,c> --group --all --tab
resume-quota         --task-id --all
interrupted-list     (none)
interrupted-resume   --task-id --tab --all
interrupted-dismiss  --task-id --tab --all
queue-edit           --id(REQ) --prompt|--prompt-file(REQ)
queue-cancel         --id(REQ)
queue-send           --id(REQ)
note                 --task-id(REQ) --text(REQ)
note-list            --repo(REQ)
note-delete          --repo(REQ) --id(REQ)
pane-open            --task-id --tab --command --direction{right|down}(right)
                     --placement{split|tab}(split) --title
pane-close           --task-id --title(REQ) --tab
pane-graphics        --task-id --tab(REQ) --image-id
tab-close            --task-id(REQ) --tab(REQ)
tab-new              --task-id(REQ) --kind{shell|engine|editor|pane|viewport}(REQ)
                     --command --model --effort --latest --file --line --pane --tab
                     --view-task --type --own
tab-split            --task-id(REQ) --tab(REQ) --action{open|close|rename|reset}(REQ)
                     --direction{right|down}(right) --leaf --title --cols --rows
tab-revive           --task-id(REQ) --tab(REQ) --restart-exited
tab-engine           --task-id(REQ) --tab(REQ) --model --effort
                     --when{after-turn|idle|now}(after-turn)
panel-show           --task-id --view{browser|files|diff}(REQ) --url --path
web                  --action{tab|nav|snap|batch|eval|fetch|handoff|screenshot}(REQ)
                     --tab-action{list|new|close|focus|handoff}(list) --id --task-id --url
                     --go{back|forward|reload}
                     --wait-until{load|domcontentloaded|none}(load) --interactive --root
                     --max-nodes --expr --await(true) --steps --steps-file --method(GET)
                     --headers --body --owner{human|agent} --reason --out --background
                     --force --timeout
notify               --title(REQ) --body --kind(done) --task-id --source --push
prompt               --title(REQ) --placeholder --initial --timeout
engine-report        --task-id
                     --kind{session-start|turn-start|turn-complete|turn-failed|turn-interrupted|awaiting-input|session-end|tool-pre|tool-post|tool-failed|pre-compact|post-compact|subagent-start|subagent-stop}(REQ)
                     --engine --tab --detail
row-token            --task-id(REQ) --text --ttl(60) --keep --key(default)
                     --tone{info|success|warning|error|muted} --clear
set-active           --task-id --none
verify               --task-id(REQ) --base --engine{codex|claude} --model --risk-only
                     --if-risky --repair --allow-same-engine --dry-run --timeout(180)
batch                --ops --file --concurrency(8) --sequential --stop-on-error
report               --delivery --outcome{done|partial|blocked|failed} --summary
                     --evidence --next --allow-empty --json
attention-dismiss    --delivery(REQ)
gate-raise           --task-id(REQ) --tab --question(REQ) --option --recommend --context
                     --look --replaces
gate-answer          --gate(REQ) --option --text
question-answer      --task-id(REQ) --tab --id --option --text
gate-withdraw        --gate(REQ)
workflow-run         --file(REQ) --args --repo
workflow-status      --run
workflow-stop        --run(REQ) --step
workflow-resume      --run(REQ) --file --args
page-publish         --file(REQ) --title --task-id --tab
space-set            --space(REQ) --key(REQ) --value --remove --if-rev
space-restore        --space(REQ) --version(REQ) --data
space-share          --space(REQ) --role{view|operate}(REQ)
space-unshare        --space(REQ) --role{view|operate}(REQ)
group-call           --member(REQ) --about
```
<!-- generated:end -->

**`send` pastes and submits unconditionally.** It does not read the target
composer or wait out a quiet keyboard: reaching a live engine tab means the
text is written to it. The only refusals left are physical — no such tab, a
dead PTY, no engine process — and each has its own code below. Sending to an
archived task is refused (`TASK_ARCHIVED`): nothing is delivered and no engine
starts; `unarchive` it first.

**`note` is the repo's durable field-note store.** One line, a verified
conclusion another session could act on — it is appended to the repo's notes
(every future session on this repo starts with them); it starts no turn in
any running session. Read them back with `note-list --repo`. This is the right home for
a resolved gotcha; an issue is for work that still needs doing.

`send --allow-empty` (and `report --allow-empty`) is the escape hatch for a
`succeeded:` send or a `report --outcome done` on a `send` delivery from a
task that legitimately produced no commits (an investigation, a review, a
question answered); without it such a claim is refused with
`EMPTY_SUCCESS_REPORT`.

**`send --expect-report` asks for a report.** The reply carries `deliveryId`
(`d-<n>`) and the pasted prompt ends with a `[ROVE] When this turn ends,
report: rove api report --delivery d-<n> …` line. A task added with
`add --require-report` (or `update --require-report on`) arms every `send`
to it. When YOU receive a prompt with that line, finish the turn with
`report --delivery d-<n> --outcome done|partial|blocked|failed --summary "…"`
(repeat `--evidence` for commits, PR urls, test results, paths; `--next` for
what the next tick should do; `--json -` for text with quotes). Run it as the
last step, before you stop. A turn that ends without it raises a
`report_missing` Inbox row for the owner. Reporting again replaces the
report; a late one clears the flag. `outcome` is `blocked` when you need the
owner, `failed` when you tried and could not. Summary max 32,000 characters.

**`send --if-runnable` skips a tick the task can't use.** The daemon checks
`should-run`, claims the tab and arms the delivery in one step, so two ticks
arriving together cannot both pass. A refusal pastes nothing and replies
`{skipped: {run:false, reason, detail?, until?, gateIds?}}` with exit 3
(a `skipped` delivery is recorded when the send would have owed a report).
`reason` is `awaiting-owner`, `report-missing`, `quota`, `engine-error`,
`engine-dead`, `awaiting-permission` or `busy`; `should-run` asks the same
question without sending. A skip is dropped, never queued.

`notify --kind` styles the toast: `done`, `needs_input`, `error` get severity
treatment and an unread mark, anything else renders neutrally. `--push` also
sends it as Web Push to every subscribed phone and browser, titled by
`--source` (default: the calling session's title), even while a page is open.
It is the channel for bots, routines and scripts to reach the owner: no chat
app reply window. Limit 6 per sender and 20 in total per hour; past it the
toast still shows and the reply is `pushed: false` with `throttled`.

`prompt` blocks on a human answering the attached TUI's input dialog —
`--timeout` defaults to 120000ms, caps at 600000. Returns `{ value }` or
`{ cancelled, reason }`. No attached TUI means no answer.

`pane-open --command` runs through the login shell's `-ilc`, so pipes and
your rc's PATH work.

`tab-close` names one exact Terminal Tab from `get-task .tabs[].id`. Unlike
`pane-close`, it also works headless: it removes the persisted tab snapshot
and ends that tab's hosted PTYs. It accepts engine, shell/command, and content
tabs; closing the last tab leaves the task open with no session. A missing or
already-closed id returns `TAB_NOT_FOUND` and points back to `get-task`.

`tab-engine` changes the model or effort of a running session: the engine restarts and
reopens the same conversation. Do not type `/model` or `/effort` into the tab for this.

`tab-revive` reopens one tab's own session when no PTY runs in it — a dead or
freeze-restored tab, or one the PTY host lost. Engine tabs resume the
recorded conversation (`resumed: true`) or start fresh without a first
message; shell tabs rerun their login shell. It never replays the task's
original prompt, and a running tab answers `revived: false, alive: true`.
`--restart-exited` also closes and relaunches an engine tab whose session is
up but whose engine is gone (`engineAlive: false`, the fallback shell's
`Engine exited (code N)` banner); a running engine is still left alone.
Split leaves are `BAD_FLAG` (use `tab-split --action reset`); previews and
viewport tabs are `TAB_NOT_REVIVABLE`.

`engine-report` is the engine adapter's own channel for reporting a session
event (`--kind`) back to the daemon — not a verb you reach for by hand.

`set-active` takes one or the other: a `--task-id` to focus, or `--none` to
clear the shared active task.

## create / edit / lifecycle

<!-- generated:begin create,edit,lifecycle -->
```text
worktree-write    --task-id(REQ) --path(REQ) --text(REQ) --more --staged --offset
                  --encoding{utf-8|gb18030|big5|shift_jis|euc-kr|windows-1252|utf-16le|utf-16be}
                  --base --force
publish           --task-id(REQ) --remote
pr-attach         --url(REQ) --task-id
add               --repo(REQ) --clone --fork --workspace{layerfs} --workspace-on
                  --sandbox{e2b|daytona} --sandbox-size{small|medium|large} --engine-there
                  --allow-fork --parent --no-parent --no-worktree --handoff-from
                  --no-dispatcher --isolate-in --title --branch --base-branch --base-for
                  --worktree-name --command --effort --model --profile --count
                  --agents <claude:2,codex:1> --agent-models <claude=opus,codex=gpt-5.2>
                  --agent-efforts <claude=high,codex=xhigh> --id --group-id
                  --status{backlog|in_progress|in_review|done|canceled|error}(backlog)
                  --pin --require-report --expect-report --activate(false) --worktree-only
                  --start --prompt|--prompt-file
space-create      --title(REQ) --id --icon --sample{list|release-board} --npm --github
update            --task-id --task-ids <a,b,c> --title --tab --branch --parent --project
                  --no-project --group --command --model --effort --pinned --kept
                  --connector --require-report{on|off} --auto-fix-ci{on|off}
                  --status{backlog|in_progress|in_review|done|canceled|error}
                  --report-branch --report-pr --report-summary --progress
theme-import      --list --terminal{ghostty|kitty|alacritty|wezterm} --name --force
                  --no-switch
bot-create        --name --id --engine --model --effort --look --prompt --soul-file --gate
                  --from --template{rove} --hello --no-hello
bot-rename        --name --id
bot-look          --id --look
bot-describe      --text --clear --id --owner
bot-chat          --id --prompt|--prompt-file --title --bring --engine --model --effort
group-board-add   --kind{point|todo|decision|link}(REQ) --text(REQ) --url
group-board-done  --item(REQ)
bot-raise         --topic(REQ) --link --worse --blocks --answered
memory-add        --text --text-file --topic --type{user|feedback|project|reference}
                  --description --at <"YYYY-MM-DD HH:MM"> --asked
memory-edit       --old --old-file --new --new-file --topic
memory-delete     --topic(REQ)
memory-save       --text --text-file --topic --expect(REQ)
todo              --task-id --add --check --uncheck --edit --text --remove --notes
                  --clear-notes
land              --task-id(REQ) --verify --dry-run --strategy{merge|squash}(merge)
                  --delete-branch --remove-worktree(true) --repo
sync              --task-id(REQ) --repo
delete            --task-id --task-ids <a,b,c> --group --cascade --force --delete-branch
                  --delete-remote --wait
archive           --task-id --task-ids <a,b,c> --group --force --dry-run
                  --promote-children
unarchive         --task-id --task-ids <a,b,c> --group --only <ID,ID> --adopt <ID,ID>
fork-from         --task-id(REQ) --tab(REQ) --message(REQ) --through
github-login      --cancel
github-logout     (none)
github-sync       --to(REQ)
github-apply      --token(REQ)
machine-update    --to(REQ)
session-move      --task-id(REQ) --to(REQ) --target-repo --dry-run --delete-source
```
<!-- generated:end -->

`update` takes any mix of its fields in one call. It validates all of them
before writing anything, then applies branch → command → model/effort →
title → pinned → status; a refusal mid-way returns `applied` (what already
landed). `--command`/`--model`/`--effort` take effect on the NEXT launch only.
Effort levels are engine-owned — the levels a vendor accepts come from its
registry entry, so check `engine-list` rather than guessing. `--report-*`
needs `--status`. With `--tab`, only `--title` is allowed.

Task `--status` and issue `--status` are DIFFERENT enums — a task is
`backlog|in_progress|in_review|done|canceled|error`, an issue is
`open|doing|hold|done`.

`land` refuses a dirty base checkout and refuses a branch with zero commits
ahead (`EMPTY_BRANCH`; `EMPTY_BRANCH_DIRTY_WORKTREE` when the worktree still
holds the uncommitted work, with a send-back recovery path). Conflict aborts
cleanly and returns the conflicted files.

`delete --wait` is what turns "queued" into an answer — without it the call
returns before the worktree is gone.

## worktree

<!-- generated:begin worktree -->
```text
ensure-worktree     --task-id(REQ)
remove-worktree     --task-id(REQ) --force
checkpoint-list     --task-id(REQ)
checkpoint          --task-id(REQ)
export-branch       --task-id(REQ)
worktree-usage      --task-id --idle-days --merged
worktree-reclaim    --idle-days --merged --dry-run
discover-adoptable  --repo(REQ)
adopt               --repo(REQ) --worktree(REQ) --branch --command --title
rewind-preview      --task-id(REQ) --tab(REQ) --message --undo --include-hand
rewind              --task-id(REQ) --tab --message --undo --to --only --include-hand
                    --expect --force
```
<!-- generated:end -->

## issues (daemon-owned)

<!-- generated:begin issues -->
```text
issue-list    --repo(REQ) --status <S1,S2> --search
issue-create  --repo(REQ) --title(REQ) --body
issue-update  --repo(REQ) --id(REQ) --title --body --task --status{open|doing|hold|done}
issue-delete  --repo(REQ) --id(REQ)
```
<!-- generated:end -->

`--id` is an int, not the ULID a task uses. `issue-update --task <taskId>` is
the kanban "move to In progress"; `--task none` unlinks. Kanban semantics are
in SKILL.md — do not move cards with `issue-update --status doing`.

## workitems (GitHub, through `gh`)

Read-only against the repo's real GitHub issues; nothing is copied into Rove's
own store. These are the INBOUND user reports; Rove issues are the backlog.

<!-- generated:begin workitems -->
```text
workitem-list   --repo(REQ) --state{open|closed|all}(open) --limit(20) --search --assignee
                --author --label
workitem-start  --repo(REQ) --number(REQ) --vendor{claude|codex|copilot|kimi|pi|omp|bob}
                --base-branch
```
<!-- generated:end -->

`workitem-list --limit` caps at 50. `workitem-start` creates a worktree +
engine whose first message carries the issue title, body, and URL, and keeps a
link back to the issue. Note it takes `--vendor` (an engine enum), not
`--command` — the one place the older vocabulary survives.

## routines (scheduled prompts)

A cron rule + a prompt + a repo (or none, `--no-repo`), owned by the daemon. By default each firing
creates a FRESH task — worktree, engine, delivered prompt. With
`--persistent-session` every firing lands in ONE standing task as the next
turn of the same conversation (a Claude Code-style routine: one window, one
vendor, messages keep arriving). An enabled routine holds the daemon alive so
it fires with no TUI attached.

<!-- generated:begin routine -->
```text
routine-list     --mode{schedule|event|hybrid}
routine-create   --repo --no-repo --name(REQ) --prompt|--prompt-file --schedule
                 --event <KIND[,KIND…]> --event-branch --event-name --event-action
                 --vendor{claude|codex|copilot|kimi|pi|omp|bob} --engine-fallback --model
                 --effort --base-branch --precheck --precheck-timeout(120)
                 --precheck-fire-on{pass|change|recover|break}(pass) --script
                 --script-timeout(120) --notify --webhook --grace(60) --persistent-session
                 --new-conversation --scrub-env --env-allow <VAR1,VAR2> --target-task
                 --target-tab --disabled
routine-update   --id(REQ) --name --prompt|--prompt-file --schedule --event <KIND[,KIND…]>
                 --event-branch --event-name --event-action --vendor --engine-fallback
                 --model --effort --base-branch --precheck --precheck-timeout(120)
                 --precheck-fire-on{pass|change|recover|break}(pass) --script
                 --script-timeout(120) --notify --webhook --grace(60) --persistent-session
                 --new-conversation --scrub-env --env-allow <VAR1,VAR2> --target-task
                 --target-tab --enabled
routine-delete   --id(REQ)
routine-run-now  --id(REQ)
routine-respond  --run(REQ) --text --prompt-file
routine-emit     --event(REQ)
                 --kind{ci_failed|pr_review_requested|issue_opened|webhook|local} --repo
                 --id --action --branch --url --detail
routine-runs     --id(REQ)
```
<!-- generated:end -->

`--schedule` is five-field cron in the DAEMON HOST's local time
(`'0 9 * * MON-FRI'`). `--precheck` is a shell command run in the repo before
the engine starts — non-zero exit skips the run without spawning an agent,
which is the cheap way to not burn a turn on "nothing to do". `--grace` is how
late a missed occurrence may still run after the daemon was down; only the
most recent missed occurrence ever runs.

`routine-create` takes exactly one of `--repo PATH` or `--no-repo` (neither is
an error, so a forgotten `--repo` never silently becomes a repo-less routine).
`--no-repo` is for a prompt that belongs to no project: each run works in its
own directory, `<home>/.rove/routines/<id>/`, as a plain directory session (no
worktree, no branch) that shows in the sidebar's "Ungrouped" group. It takes
no `--base-branch`, and a routine can't switch between a repo and no project
after it is saved.

Pick the mode by what the prompt DOES. A routine that EDITS code wants the
default: each run is its own branch you can review and land; a week of runs
piled onto one branch is a branch nobody can merge. A routine that ASKS the
same question every day (a trend check, a digest, "what changed since
yesterday?") is worthless from zero each morning — give it
`--persistent-session`. Its standing task is folded behind the sidebar's
`N routine sessions` row, raises an Inbox entry when a turn finishes, and
never wins the cold-start "which task to open" fallback. The daemon stops a
routine task's engine when each run's turn ends; the next firing starts it again
in the SAME worktree and reopens the same conversation where the engine can
resume one, and records that run as `revived`, not `dispatched`. A routine that
works a queue and needs no memory of earlier runs adds `--new-conversation`:
same standing task and worktree, a new conversation every run, so the
transcript does not grow.

GitHub events need no webhook: the daemon polls with the machine's `gh` login.
`--event pr_review_requested` fires when any PR newly asks for the owner's
review; `--event ci_failed` when checks go red on any open PR they authored.
With `--repo` on a GitHub checkout, `--event issue_opened` and `--event webhook
--event-name pull_request|release|create|push … [--event-action opened|published|tag]`
fire on that repo's activity; a repo-scoped routine sees only its repo, a
`--no-repo` one sees every repo. Each event fires once, also across restarts.

A bare `--enabled` means true, so pausing a routine is
`routine-update --id <id> --enabled=false` (the same `=false` spelling
`update --pinned=false` uses).

`routine-update --schedule` re-anchors the next run. `--precheck ''` clears it, as
`--model ''`, `--effort ''`, and `--env-allow ''` clear the routine's model pin,
effort pin, and env allowlist. `--scrub-env` strips common sensitive host env vars
(`*_SECRET*`, `*_TOKEN*`, `*_API_KEY*`, `*_PASSWORD*`, `*_PRIVATE_KEY*`, `AWS_*`,
etc.) from precheck, `--script`, and routine session launches while keeping baseline
and operational `ROVE_*` vars; `--env-allow VAR1,VAR2` keeps exact listed vars.
`routine-run-now` skips the precheck deliberately (asking for it IS the answer)
and bypasses backoff. A failure can delay the next scheduled attempt. `routine-delete` leaves already-created tasks
alone.

A delivered routine prompt starts with `[ROVE ROUTINE] "<name>" run #<n> — when
done, report with: … rove api report --delivery d-<n> … (only if something
happened or you are blocked)`. When the run found something or you are stuck,
finish by reporting THAT delivery (`report --outcome done|partial|blocked|failed
--summary …`): lead with the conclusion, markdown welcome, 32,000 characters
max. Reporting again replaces the answer. `routine-respond --run <runId>
--text …` still works; it is `report --outcome done` on the same delivery.
With nothing to report, just stop: the delivery goes `quiet`, with no Inbox
row. In a standing session, a run whose prompt you already have says the
instructions are unchanged; follow the earlier run's prompt again.

Run statuses from `routine-runs`: `dispatched`, `revived` (standing session's
engine started again for this run, same worktree and conversation), `skipped_precheck` (nothing to do),
`skipped_missed`, `skipped_unavailable`, `dispatch_failed`.

## discover / feedback

<!-- generated:begin discover,feedback -->
```text
schema       --verb --group --all
engine-list  --status
repo-match   --origin --root --allow-fork --path
repo-list    (none)
feedback     --title(REQ) --body(REQ) --kind(bug)
```
<!-- generated:end -->

Bare `schema` is the compact index; `--verb <name>` drills into one verb,
`--group <g>` lists one group, `--all` dumps everything. `engine-list` is the
ids + RAW launch command + protocol.

`--repo` takes a repo id as well as a path: `owner/name` (GitHub),
`host/owner/name`, or a remote URL. An id resolves to the checkout on the
machine that runs the verb (its `rove machine primary`, else a clean one).
`add --repo <id> --clone` clones it into `~/.rove/repos/<host>/<owner>/<name>`
when that machine has none; `--allow-fork` accepts a checkout there under
another origin. Forwarded with `--machine`, a missing checkout is
`NO_REMOTE_CHECKOUT` and a fork-only one is `FORK_MATCH`. `repo-match` answers which checkout an `--origin`/`--root`
resolves to (`{ repo, fork?, checkouts, searched }`); `repo-list` lists a
machine's repos by id (`{ repos: [{ id, primary, checkouts }] }`) — pass
`--machine <alias>` to ask another machine.

`feedback` files a GitHub issue on the Rove repo through `gh` (`--kind` picks the
label: bug, idea → enhancement, question) and appends an environment block.
It returns `{ filed: true, url, number }`; with no usable `gh` it returns
`{ filed: false, url, hint }` where `url` is a prefilled new-issue link — hand
it to the user. Rove's own product feedback channel, not a way to file work
for another project.

## Error codes

Errors go to stderr as `{"error":{"message","code",...}}`. Most carry `hint`
(what to do) and `nextCommandArgs` (argv for the same executable — run
`rove <args...>` verbatim).

| Code | Means | Recover |
|---|---|---|
| `BAD_FLAG` | flag not on that verb | check the table above, then `schema --verb <v>` |
| `BAD_SCRIPT` | the workflow script does not parse | plain JavaScript only: no `import` or types, and no `export` but `export const meta = { … }` first |
| `TASK_NOT_FOUND` | id deleted or mistyped | `rove api list` |
| `EMPTY_SESSION` | `add` with nothing to run, from any caller: it would be a task with no agent | add `--prompt` or `--start` for a session, `--worktree-only` for a checkout |
| `DELIVERY_NOT_FOUND` | `report --delivery` names no delivery | copy the id from the prompt's `[ROVE]` line; `deliveries --task-id <id>` |
| `DIRTY_WORKTREE` | `delete` on a worktree with uncommitted files | send the worker back to commit, or `delete --force` to discard |
| `ISSUE_NOT_FOUND` | no issue with that number in this repo | `rove api issue-list --repo <path>` |
| `NO_ENGINE_TAB` | live tabs exist, none is an engine | `--tab tab-N` from `pty-list`, or `add --no-worktree` |
| `TAB_NOT_FOUND` | `--tab` names a closed/unknown tab | `get-task` for the live `.tabs[]` |
| `DISPATCHER_UNREACHABLE` | bare `send` reply, dispatcher gone | nothing alive to reply to — never silently spawns |
| `UNCONFIRMED` | the session never said whether it took the message | look with `read-output` before sending it again |
| `EMPTY_SUCCESS_REPORT` | `succeeded:` or `report --outcome done` from a branch with 0 commits | commit first, or say so with `--allow-empty` |
| `SOURCE_CHANGED` | `read-output` cursor's target moved | re-read without the cursor |
| `EMPTY_BRANCH` | `land` on zero commits ahead | the worker committed nothing |
| `UNSUPPORTED` | `interrupt` on an engine that never declared how it is interrupted | stop it by hand in its tab, or `tab-close` |
| `NOT_RATE_LIMITED` | `resume-quota --task-id` on a task not waiting on a quota reset | `collect` for its `.activity.state` |
| `WATCH_TIMEOUT` | `watch` hit --timeout before any --until state | nothing happened yet, not "nothing will" — `collect --task-ids` |
| `DAEMON_GONE` | the daemon died mid-`watch` | `rove daemon status`, then re-run the watch |
| `WORKTREE_NAME_TAKEN` | `add --worktree-name` names a directory already in use | pick another name, or omit the flag for a generated one |
| `INVALID_WORKTREE_NAME` | `--worktree-name` is not one plain path segment | letters/digits/`.`/`_`/`-`, not starting with `.` |
| `NO_LOCAL_CHECKOUT` | `add --repo <id>`, and this machine has no checkout of it | `--clone`, or `--repo` with a checkout's path |
| `CLONE_FAILED` | `--clone` could not `git clone` the repo | check `git ls-remote <url>` there, or clone by hand and pass the path |
| `DESKTOP_UNAVAILABLE` | `rove-desktop` is not running, and only `web nav <url>` works without it | show the page with `web nav <url>`; the rest needs `rove-desktop` |
| `PROFILE_NOT_FOUND` | `add --profile` names no entry under `engineProfiles` in `state.json` | define it in `state.json` or list configured profiles with `engine-list` |
| `PROFILE_VENDOR_MISMATCH` | `add --profile` belongs to a different engine than the resolved one | pass `--command <vendor>` matching that profile, or pick a matching profile from `engine-list` |

Daemon-side refusals carry their OWN code (`DIRTY_WORKTREE`, `LAND_CONFLICT`,
`MISSING_REF`, `GIT_COMMAND_FAILED`, …), not `RPC_ERROR`. Match on `code`; the
`message` is prose for a human and does not repeat the code.
