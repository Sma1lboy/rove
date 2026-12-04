# Orchestrating many agents

[Concepts](CONCEPTS.md) names the pieces and the [API reference](API.md)
lists the verbs. This page is the missing middle: how you actually run
several agents at once — when to isolate, how wide to fan out, how results
come back, and what goes wrong.

Everything here works from a plain shell. It also works from *inside* an
engine session Rove manages: an agent with `rove` on its PATH can spawn and
supervise its own workers with the same commands, and Rove records who
spawned whom so replies route home automatically.

## Task, shared child, or split?

The most common orchestration mistake is picking the wrong isolation level.
A Task is one engine conversation. Another conversation is a **child task**
under it, and a child either shares its parent's directory or gets its own
worktree. Isolation drops at each step down:

```text
new Task            → own worktree + own branch   (parallel work can't collide)
child, own worktree → own worktree, branch cut from the parent's tip (`add` from a session)
child, shared dir   → own conversation, SAME files (`add --no-worktree`)
new Split           → same screen, one tab divided (a monitor beside the work)
```

| You want | Use | Because |
|---|---|---|
| Independent attempts, comparable results | New top-level tasks (`add --no-parent`, `--count N`) | Each gets its own worktree and branch from the repo's default base; nothing can overwrite anything |
| Sub-work that builds on this branch's current state | `add` from the session | It nests under the session, in its own worktree branched from the parent's tip; uncommitted changes do not come along (`parentDirty` says so) |
| A second opinion on the *same* working tree | Shared child (`add --no-worktree`) | Separate conversation, shared files — deliberate, and deliberate collisions too |
| A different engine on the same files | Shared child with `--command` | The child pins its own engine; the parent's is untouched |
| Logs, tests, `btop` next to the work | Split (`pane-open`) | A split is layout, not delegation — it isolates nothing |

The rule that decides every ambiguous case: **a shared child uses the
parent's directory and branch; only a new task or an `add` with a worktree
gets its own.** Two conversations editing the same file
will conflict — that's a feature when you asked for a helper, a bug when you
wanted parallel attempts. When in doubt, take a new task: it is the only
choice whose isolation cannot corrupt work in progress.

Deleting a parent promotes its children to the parent's own parent (or to top
level) and leaves them running; `delete --cascade` removes the whole subtree.
A directory is deleted only when no remaining task points at it, so removing a
shared child never touches the parent's files.

One boundary the worktree isolation does NOT cover: **`git stash` is never
safe in a managed worktree.** The stash stack lives in the repo's common dir
(`.git/refs/stash`) and is shared by every linked worktree — two parallel
tasks that stash can pop or drop each other's work. Commit instead; a commit
is per-branch and isolates exactly the way the model promises.

## Fan out

`add` creates one task; `--count` makes it a parallel round — N sibling
tasks of the same prompt, each in its own worktree and branch, sharing a
`groupId` and `#i/N` titles:

```bash
rove api add --repo "$PWD" --count 3 \
  --prompt "Simplify the auth flow. Commit when tests pass."

# Mixed fleet: engine ids from `rove api engine-list`, with per-engine counts.
rove api add --repo "$PWD" --agents claude:2,codex:1 \
  --prompt "Simplify the auth flow. Commit when tests pass."
```

Ground rules that make rounds worth running:

- **3–4 attempts is the sweet spot.** The hard cap is 10 from a shell and 5
  from the TUI's fork composer (`ctrl+a` `f`, ATTEMPTS row), but comparing ten
  diffs costs more than it buys. Fan out wide only when attempts are cheap to
  judge (a failing test either passes or it doesn't).
- **The prompt is the whole brief.** Workers don't share your conversation;
  each one starts cold in a fresh worktree. Scope, constraints, and the
  definition of done all go in `--prompt` — including "commit your work",
  or you'll get green tests and an empty branch.
- **One level of fan-out.** Workers should not spawn their own rounds;
  a tree of agents spending tokens on the same problem is how budgets die.
- **Don't fan out for a fix you'd accept from anyone.** One task is fine.
  Parallel rounds pay off when approaches genuinely differ.

## Read `context` when you lack the state

A coordinator that remembers is a coordinator that is wrong. Between two of
its turns a worker can finish, crash, hit a permission prompt or have its PR
approved — none of which the coordinator witnessed. So read `context` at the
start of a session and whenever you need state you do not have. A turn
started by a `[ROVE REPORT]` line or a peer message that already carries the
outcome acts on that message instead of re-reading the fleet:

```bash
rove api context --repo "$PWD" --text
```

```text
repo /Users/j/rove · 4 tasks · 1 in the inbox
  waiting-on-you   4KN2SM  simplify auth [fix/auth] — permission_needed 6m
  landing          9QT1XZ  cache the index [perf/index] — idle 12m · ci:passing · PR#1041
  ready-for-review 2FF0LA  flaky sync test [fix/sync] — turn_complete 2m · “root cause was a shared clock”
  working          7BBQ3M  docs pass [docs/api] — running 1m
inbox (1 unhandled):
  permission_needed  4KN2SM
field notes (2, newest first):
  #7 test/daemon needs ROVE_INCLUDE_SOCKET=1 or it silently skips
```

The rows are sorted so the **first line is what needs you next**, and the
`group` is **derived** — from the worker's report, the daemon's PR
observation, arbitrated engine activity and tab liveness — not from the
`status` field a crashed worker left behind. `unknown` is its own group: when
the activity registry cannot answer, `context` says so instead of calling the
task idle. Full field list and the debounce rules: [API reference](API.md#read).

Drop `--text` for the structured rows when you are going to act on the
fields (`group`, `rank`, `checkState`, `report`) rather than read them.

A long-running worker can leave a line there without messaging anyone:
`rove api update --progress "running the e2e suite"` replaces its previous
line, and `context --text` shows it on the worker's row
(`now: “running the e2e suite” 3m ago`) until the worker's next report. It types
into no tab and changes neither the status nor the report, so the dispatcher
reads it when it looks instead of being woken for it.

`context` is the orientation read; `collect` is still the one you open before
landing anything, because it is the one that shows the branch's real
ahead-count and diffstat.

## The report-back loop

Rove's completion contract is a *message*, not stored state. When a task is
created from inside another Rove session, the creator's task + tab are
recorded as the new task's **dispatcher**. A worker sends exactly one outcome
signal when it finishes:

- **Its prompt was armed** (`send --expect-report`, `add --require-report`):
  `rove api report --delivery d-<n> …`, nothing else. Rove pastes one line
  into the dispatcher's tab — `[ROVE REPORT] "<title>" (task <id>, branch <b>)
  done: <summary's first line>` — so the worker sends no `succeeded:` message.
- **Its engine hits a usage or billing limit**: Rove pastes one line into the
  dispatcher's tab — `[ROVE WORKER] "<title>" (task <id>, branch <b>) hit its
  usage limit; Rove resumes it automatically at <time> UTC.` (or that no reset
  is known, or that a billing stop needs a human) — once per wall, and not
  while the dispatcher's own tab is on a limit, at a prompt or at a menu.
- **Otherwise**, one bare `send` — no `--task-id` — routes its outcome back
  to that exact tab:

```bash
rove api send --prompt "succeeded: auth flow simplified (branch fix/auth-simplify)"
```

```mermaid
sequenceDiagram
  participant C as Coordinator (engine tab)
  participant R as Rove daemon
  participant W as Worker task
  C->>R: add --count 3 --prompt "…"
  R->>W: worktree + branch + engine, dispatcher recorded
  W->>W: work, commit
  W->>C: bare send — "succeeded: … (branch …)"
  C->>R: collect / land
```

What makes this loop work:

- **Coordinators don't poll.** Each outcome arrives in the coordinator's own
  chat: a `[ROVE REPORT]` line for an armed prompt, else a
  `[ROVE PEER]`-prefixed message carrying the sender's task id and a
  ready-made reply command. Neither needs an answer. Keep working, or end the turn; the messages
  come to you. Every `send` costs the receiver a full engine turn, so a
  polling loop burns both sides' budgets for nothing.
- **Workers report the branch name.** The coordinator needs it to `land`.
- **"Succeeded" means committed.** The only thing `land` can merge is
  commits on the worker's branch. Green tests in a dirty working tree are
  not a deliverable — `land` will refuse an empty branch (`EMPTY_BRANCH`).
  `send` refuses the claim earlier: a `succeeded:` report from a managed task
  with 0 commits fails with `EMPTY_SUCCESS_REPORT` and never reaches you.
  A worker whose task legitimately produced no commits passes `--allow-empty`.
- **"CI is green" means `checkState: passing`.** Rove polls each task's PR
  checks onto `.task.prStatus.checkState` (`rove api get-task`), so a
  coordinator reads CI truth instead of trusting a worker's summary of its
  own local test run.
- **A report is a claim, not a verification.** Read the winner's actual diff
  before merging it (`collect` shows ahead counts and diffstats; `git log`
  in the worktree shows the truth).

A task created outside the loop, or under the wrong coordinator, joins it
later: `rove api update --task-id A --parent B` moves A under B and points A's
reply address at B, so A's bare `send` reaches B. A's engine, tabs, worktree
and branch keep running untouched. `--parent none` makes it top level again.

Peer messages aren't limited to the dispatcher. Any session can message any
task's engine tab — `send --task-id <id> --tab tab-N` — and because peers
share a filesystem, a prompt can carry file paths: a screenshot, a log, a
diff. The receiver opens them with its own tools. That is the whole
coordination surface; there is no separate message bus to learn.

## Unattended loops: hard reports

A scheduler that ticks a task with `send` (a cron, a routine, a standing
session) cannot tell "finished and reported" from "the turn ended, or the
engine died". Arm each tick so Rove can:

```bash
rove api send --task-id <id> --expect-report --prompt-file tick.md
# → { …, "deliveryId": "d-41" }
```

Or set it once and every `send` to that task is armed:
`rove api add --require-report …`, `rove api update --task-id <id> --require-report on`.
The task's own first `--prompt` on `add` is armed too (`add --expect-report` arms only that prompt).

The delivered prompt ends with a `[ROVE]` line naming the delivery. The agent
closes the tick as the last step of its turn:

```bash
rove api report --delivery d-41 --outcome done \
  --summary "Merged 2 PRs, fixed the flaky test" \
  --evidence "PR #88" --evidence "bun test: 412 pass" \
  --next "Look at the failing nightly job"
```

`outcome` is `done`, `partial`, `blocked` or `failed`. If the turn completes
or fails with no report, the engine dies, or the tab sits idle for 10 minutes,
the delivery becomes `missing` and the owner's Inbox gets a **report missing**
row. A late `report` clears it. A permission prompt does not count as a stop.
Rove records the state only; it does not yet hold back the next tick.

The loop prompt reads the recent history instead of a growing notes file:

```bash
rove api deliveries --task-id <id> --limit 5   # newest first: outcome, summary, evidence, next, or why it went missing
```

Full contract: [API → deliveries](API.md#read),
[design/long-run-controls.md](design/long-run-controls.md).

## Fan in

Compare, pick, close the round:

```bash
# One snapshot of the whole round: branch, running state, tabs,
# uncommitted changes, ahead count + diffstat vs base per task.
rove api collect --task-ids <a>,<b>,<c> --pretty

# Merge the winner's branch into the base repo's CURRENT branch —
# check the base checkout is on the branch you mean, first.
rove api land --task-id <winner>

# Losers: delete removes the worktree but keeps the branch (git is the durable record).
# Removal runs in the background, so a plain delete only reports that it was
# QUEUED. Cleaning up a batch? Pass --wait and read `status` — a worktree git
# cannot remove comes back as `failed` with the reason instead of vanishing
# into daemon.log.
rove api delete --task-id <loser1> --wait
rove api delete --task-id <loser2> --wait

# Or close the whole round in one call, by the groupId `add --count` returned:
# one entry per sibling, and a refusal on one (a dirty worktree) is recorded
# there rather than aborting the rest.
rove api delete --group <groupId> --wait
```

`land` refuses a dirty base checkout, and on merge conflict aborts cleanly
and returns the conflicted files for manual resolution. `delete` removes a
loser's worktree but keeps its branch (git is the durable record); `land`
removes the winner's worktree in the same call by default. Finish rounds —
a sidebar full of stale attempts is where the next round's confusion comes from.

## Batch operations

When managing several sessions at once, avoid looping separate CLI processes. Six verbs accept `--task-ids a,b,c` (and `--group <groupId>` where applicable) to run concurrently in one call: `collect`, `update`, `interrupt`, `archive`, `unarchive`, and `delete`.

To run a mixed list of verbs over a single daemon session, pass a JSON array or NDJSON stream to `rove api batch`:

```bash
rove api batch --ops '[
  {"id":"status","verb":"list","params":{"status":"in_progress"}},
  {"id":"ports","verb":"ports","params":{"all":true}}
]'
```

| Flag | Values | Default | What it does |
|---|---|---|---|
| `--ops` | Inline JSON array or NDJSON | none | Up to 100 `{ verb, params?, argv?, id? }` entries; conflicts with `--file` |
| `--file` | File path or `-` | stdin | Reads ops from a file or stdin when `--ops` is omitted |
| `--concurrency` | Integer 1–32 | `8` | Maximum ops running in parallel; conflicts with `--sequential` and `--stop-on-error` |
| `--sequential` | flag | off | Runs ops strictly one by one in input order |
| `--stop-on-error` | flag | off | Runs sequentially, halts after the first failure, and marks remaining ops `skipped` |

Results return in input order as `{ ok, count, succeeded, failures, skipped?, results }`. Nested `batch` calls and streaming `cliOnly` verbs (`watch`, `pane-graphics`) are refused.

## Failure modes

**Silence is a checkpoint, never a verdict.** A quiet worker may be mid-turn,
or stuck on a permission prompt. Don't mark it failed, don't auto-retry —
peek and nudge:

```bash
rove api get-task --task-id <id>          # .running, per-tab alive
rove api read-output --task-id <id>       # its actual session output
rove api send --task-id <id> --prompt "Status? Reply succeeded/failed + branch."
```

**A test failure in a fresh worktree may be fake.** A managed task's worktree
is a brand-new checkout: no `node_modules`, no build artifacts. Missing
dependencies masquerade as product bugs ("Could not resolve: react-dom/client"
reads like a regression). Repos with an install step should commit
`.rove/init.sh`, which runs once per worktree before the engine starts — see
[Configuration](CONFIGURATION.md#per-repo-init). Before believing a failure a
worker reports, confirm the install ran, and compare against the same command
on the base branch.

**"Succeeded" without commits.** The classic empty-merge: a worker ran
everything, passed everything, committed nothing. `land` fails with
`EMPTY_BRANCH` — send the worker back to commit rather than merging by hand.

**`send` refuses instead of guessing.** A task whose live tabs include no
engine gets `NO_ENGINE_TAB` (address one with `--tab tab-N` from `get-task`'s
`.tabs[]`, or start another conversation with `add --no-worktree`); an engine that exited back to its
shell gets `ENGINE_NOT_RUNNING`. Errors carry a `hint` and often
`nextCommandArgs` — argv you can run verbatim to recover.

**Everything else:** `rove api inspect` is the one-read diagnostic — daemon
activity, live PTY sessions, death records with output tails, and the tab
snapshots the sidebar renders from.

## End to end

A complete round, from a plain shell, in a repo with a committed
`.rove/init.sh`:

```bash
# 1. Fan out three attempts.
rove api add --repo "$PWD" --count 3 \
  --prompt "The flaky test in test/sync.test.ts fails ~1 in 5 runs.
Find the root cause and fix it. Run the suite 20x to confirm.
Commit with a descriptive message when green."
# → { "tasks": [ { "taskId": "…", "branch": "…" }, … ] }

# 2. Do something else. From inside a Rove session, outcomes arrive as
#    messages. From a plain shell, check in when you're ready:
rove api collect --repo "$PWD" --pretty

# 3. Verify the most promising attempt — its worktree is a real checkout:
rove api get-task --task-id <winner>       # .task.worktreePath, .task.branch
git -C <worktreePath> log --oneline main..HEAD
git -C <worktreePath> diff main...HEAD

# 4. Land it, delete the losers' worktrees (branches stay). `delete --group`
#    closes the round in one call — including the landed winner's own row,
#    which is spent once its branch is merged.
rove api land --task-id <winner>
rove api delete --task-id <loser1> --wait
rove api delete --task-id <loser2> --wait
```

The same round run *by an agent* differs only in step 2: the workers'
outcomes (`succeeded:`/`failed:` messages, or `[ROVE REPORT]` lines for armed
prompts) land in its chat unprompted, because its own
task + tab were recorded as each worker's dispatcher at `add` time.

## See also

- [API reference](API.md) — every verb and flag; `rove api schema` when the
  page and the binary disagree.
- [Concepts](CONCEPTS.md) — Task, Worktree, Terminal Tab, Engine, Daemon.
- [Sessions](SESSIONS.md) — what survives detach, daemon restarts, reboots.
- [Routines](ROUTINES.md) — the scheduled cousin: cron-fired prompts that
  each create a fresh task.
