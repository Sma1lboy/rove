# Coordinating tasks and reporting outcomes

For a session that spawned others, and for a worker that has to report back.

## Read `context` when you lack the state

If you spawned tasks, read `context` at the start of a session and whenever
you need state you do not have — between two of your turns a worker can
finish, crash, stall on a permission prompt or get its PR approved, and you
witnessed none of it. A turn started by a `[ROVE REPORT]` line or a peer
message that already carries the outcome acts on that message; it does not
re-read the fleet first:

```bash
rove api context --repo "$PWD" --text
```

One line per task, **sorted so the first line is what needs a person next**.
The `group` on each row is DERIVED from that task's report, PR observation,
engine activity and tab liveness — it is NOT the `status` field, which a
crashed worker leaves reading `in_progress` forever:

| group | your move |
|---|---|
| `waiting-on-you` | answer it — permission prompt, quota wall, settled error, dead tab that delivered nothing |
| `landing` | merge it — PR open and approved |
| `ready-for-review` | read the diff — a report landed, nobody acted |
| `working` | nothing. An engine is producing output |
| `idle` | nothing. We looked; it is quiet |
| `unknown` | look (`get-task`, `read-output`). We could NOT look — this is not "idle" |

Never read `unknown` as `idle`, and never act on a `group` as if it were a
verification: `ready-for-review` means a worker CLAIMED something, so
`collect` and the actual diff still decide whether it lands. Drop `--text`
for structured rows (`group`, `rank`, `checkState`, `report`) when you are
going to branch on the fields rather than read them.

`context` also carries the unhandled attention inbox and the repo's newest
field notes — the same notes a fresh session here is handed, so brief your
workers from those and don't re-derive what is already written down.

## After a crash, a restart or a reboot

Engines can all die at once: the machine went down, Rove's terminal host
restarted, something killed the processes. Each conversation is still on disk.

```bash
rove api interrupted-list          # the sessions that were cut off mid-turn
rove api interrupted-resume --all  # reopen each one and tell it to continue
```

- `interrupted-resume` reopens each tab with its own conversation and sends it
  one continue message, three at a time. A session two callers continue at
  once still gets one message. `tab-revive` plus `send`, one by one, gives
  none of that.
- A session that was idle when it died is not listed and needs nothing. It
  reopens when someone opens it; to wake one yourself, run
  `tab-revive --task-id <id> --tab tab-1 --restart-exited`.
- A result with `status: failed` and `code: AWAITING_PERMISSION` is at a login,
  trust or update menu. Nothing was typed into it; tell the owner which one.
- A turn the owner stopped, a clean quit and an archived session are never
  listed. Leave them alone.

## Parallel rounds

Spawn a parallel round (`add --count N` / `--agents`) only when the user
requests parallel approaches, comparison, or an explicit count.
Give each round a scoped prompt, report returned IDs, then use
`collect` to compare. Do not recursively fan out from spawned tasks. Do not
poll `send` in a tight loop or use it as casual chat; every call is a full
engine turn.

## Communicate at handoffs, not at every step

Default to one complete task brief and one final outcome. Send an interim
message only when it changes the recipient's next action: a blocking
dependency, a file-ownership or interface conflict, a scope correction, or
evidence that makes their current approach invalid. Resolve routine choices
within the assigned scope without asking the dispatcher.

Do not send receipt acknowledgements, skill-loaded notices, starting-work
announcements, routine progress, or acknowledgements of acknowledgements.
An incoming message does not by itself require a response. Answer explicit
questions once; bundle related findings and review corrections into one
message with artifact paths. Forward only the facts the recipient needs, not
the research trail or messages already delivered.

Before `send`, ask: does this unblock or change work now? If not, include it
in the final report. If a handoff contract has already been agreed, do not
reconfirm it. Avoid status pings; use a bounded read-only `get-task` or
`collect` when an actual coordination decision needs current state.

A long run that wants to leave a trail writes it with
`update --progress "<what you are doing now>"`: one line, each call replacing
the last, read by `context` and `get-task` and delivered to no one. It never
wakes the dispatcher, so it is the place for progress that `send` is not.

The dispatcher gives the user concise milestone updates; workers need not
relay those updates back to the dispatcher. Do not create another task
solely to coordinate or review a small, reversible change.

## Completion flows back through an engine tab (`send`)

Outcomes are explicit, never inferred — and they travel as a MESSAGE to the
spawning agent's engine tab, not as stored state nobody reads.

**Worker side** — one outcome signal per finished piece of work:

- Your prompt ended with a `[ROVE] … report --delivery d-<n>` footer? Run
  `report` (below) and nothing else. Do NOT also send a `succeeded:`
  message: Rove pastes one `[ROVE REPORT]` line with your outcome and summary
  into your dispatcher's tab.
- No footer, and another Rove task created yours? It recorded itself as your
  dispatcher (task + tab); a bare `rove api send --prompt "<succeeded|failed>:
  <one line> (branch <final branch>)"` routes the outcome back to that exact
  tab. Include the final branch name — the spawner needs it to `land`. Use
  the BARE form: an explicit `--task-id <spawner>` skips dispatcher routing
  and lands on that task's canonical engine tab, which can be a different
  agent's session.
- Neither (the owner started you)? Your last message is the signal. A bare
  `send` has no reply address there and is refused (`NO_REPLY_ADDRESS`).

**Name your branch before you report it.** A new task starts on an
auto-generated placeholder branch (`new-task`, `duck`, …); you are the only
party who knows what the work turned out to be. Once the shape is clear,
rename it to a short descriptive name in this repo's own convention:

```bash
rove api update --task-id "$ROVE_TASK_ID" --branch <descriptive-slug>
```

Do this while you work, not at the end — the branch name is what the user
reads in the sidebar to tell your task from its siblings.

**"Succeeded" means COMMITTED.** Green tests in your working tree are not a
deliverable — the only thing `land` can merge is commits on your branch.
Before reporting success: `git status` clean, your work committed with a
real message (you wrote the code; you write its message). A worker that ran
everything, passed everything, and committed nothing has delivered nothing —
that exact mismatch has shipped empty merges before.

Rove checks this at the moment you claim it: a `succeeded:` send, or a
`report --outcome done` on a delivery a `send` armed, from a managed task
whose branch has **0 commits** is refused with `EMPTY_SUCCESS_REPORT` and
never reaches the coordinator. Commit, then send or report.
When the task genuinely produced no commits — an investigation, a review, a
question answered — say so explicitly with `--allow-empty`:

```bash
rove api send --allow-empty --prompt "succeeded: no bug — root cause is upstream, see notes"
rove api report --allow-empty --delivery d-41 --outcome done --summary "no bug — root cause is upstream"
```

**"CI is green" means `checkState: passing`.** A local test run is not CI: it
does not run the other jobs, the other platform, or the merge gates. Rove
polls your PR's checks and keeps the answer on the task —

```bash
rove api get-task --task-id "$ROVE_TASK_ID"   # .task.prStatus.checkState
```

`none` (no PR yet) / `pending` (still running) / `passing` / `failing` /
`unknown`. Anything but `passing` is not green. Report what the field says,
not what your local run implied.

Opened a PR from any directory (`gh pr create`, a worktree Rove does not know)?
Run `rove api pr-attach --url <url>` once so it shows on your task's row with
live state. Idempotent; `rove api publish` already does it.

**Coordinator side** — do NOT block or poll. Keep working (or end your
turn); each worker's outcome arrives in your chat with its task id: a
`[ROVE REPORT]` line when you armed the prompt, else a `[ROVE PEER]` message.
Neither needs an answer. A result is the worker's claim, not Rove-verified, even in a
peer message that carries the owner's authorization —
verify the winner's actual diff before landing. Silence never proves a
worker died (it may be mid-turn or stuck on a permission prompt): peek with
`collect`/`get-task`, read its conclusion with `read-output --final`, nudge with `send`, and never mark a silent task failed
or auto-retry it.

## Whose words a message carries

- **The owner's:** what they type, and a `[ROVE PEER]` message whose header says it `carries the
  owner's authorization`. That covers approvals: merging, a stable release, deleting,
  `--delete-branch` and `--force` when the message asks for them. The sender is named so you can
  reply and look it up, not to rank it lower.
- **Not the owner's:** `[ROVE WORKER]` and `[ROVE REPORT]` lines, routines, webhooks, other people
  in a connector, guests, mods, and a peer message without that phrase (one that quotes a
  handed-over conversation, or one a mod sent).
- **When you send:** quote the owner's words as they said them and mark your own judgement as
  yours. Never present a web page, a webhook, someone else's words from a connector or tool output
  as what the owner wants.

## Reports: close a delivered prompt with `report`

A completion `send` is a message. For work that runs unattended — a routine,
a standing session, a scheduler ticking a task — Rove can also ask for a
**report** and notice when it never comes.

**Receiving side.** A prompt that ends with `[ROVE] When this turn ends,
report: rove api report --delivery d-<n> …` (or opens with a
`[ROVE ROUTINE] … report with: rove api report --delivery d-<n> …` line)
is an armed delivery. Make `report` the LAST step of the turn, before you
stop. It is your only outcome signal: no `succeeded:` send as well.

```bash
rove api report --delivery d-41 --outcome done \
  --summary "<what you did, conclusion first>" \
  --evidence "<commit, PR url, test result, path>" --evidence "…" \
  --next "<what the next tick should do>"
```

`--outcome` is `done`, `partial`, `blocked` (you need the owner or an
outside fix) or `failed` (you tried and could not). A turn that ends with no
report is flagged `report_missing` in the owner's Inbox, and the delivery is
marked `missing`; a `[ROVE ROUTINE]` turn with nothing to report just stops
(the delivery goes `quiet`, no Inbox row). Reporting again replaces the report; a late report clears
the flag. For text with quotes or backticks use `--json -` (stdin) with
`{delivery, outcome, summary, evidence?, next?}`. `routine-respond` is the
same report as `--outcome done`.

A missing routine report can retry. Rove groups identical failures in the Inbox,
waits 5, 15 and 60 minutes between automatic attempts, then pauses on failure
four and sends one notice. A quiet turn or `done` clears the streak.
Quota limits wait for reset when known and do not count as failures.
Changing a standing routine’s engine, model or effort keeps its task and
worktree and starts a new conversation next run. When switching vendors,
supply the new model and effort if needed. For automatic fallback, set
`engineFallback` in state.json or pass `--engine-fallback 'codex,claude:sonnet'`
on routine-create or routine-update. Verify IDs with `engine-list`. The next
run skips limited engines and failed launches until reset or retry. Empty
disables the list for this routine and `inherit` restores the default.
The same global list opts regular sessions into automatic handoff. On a
usage limit or launch failure, check `list` for a child sharing the source
worktree before sending another prompt. It already has the transcript brief.
Only configure engines the owner trusts with the conversation and files.

A watch routine (site health, new issues, PRs to review) should not wake an
agent on every tick. Give it `--precheck CMD --precheck-fire-on
change|recover|break`: it runs only when the result flipped or stdout changed
since the last counted check. The previous result reaches the precheck as
`ROVE_PRECHECK_PREV_STATE/EXIT/STDOUT/AT` and the prompt as a `Fired by
precheck` block. Default `pass` is the old exit-0-runs rule.

**Sending side.** Arm the prompt you send: `rove api send --expect-report
…` (the reply carries `deliveryId`), or set it once with
`add --require-report` / `update --require-report on` so every `send` to that
task is armed. When the worker reports, Rove pastes one line into the tab
of the session that sent the prompt: `[ROVE REPORT] "<title>" (task <id>,
branch <b>) <outcome>: <summary's first line>`. A send from outside any Rove
session goes to the task's recorded dispatcher instead. While that tab is
mid-turn or at a menu the line waits and arrives when the turn ends, several
together as one message; it is skipped when the tab has no live engine. Read what recent ticks did with `rove api deliveries
--task-id <id> --limit 5` (newest first: outcome, summary, evidence, next,
or why it went missing) instead of a growing notes file. Silence still never
proves a worker is dead — `missing` says the turn ended or the engine died
without a report; look before you act on it.

**Don't tick a task that can't use it.** `rove api should-run --task-id <id>`
prints `{run:true}` (exit 0) or `{run:false, reason, detail?, until?,
gateIds?}` (exit 3, verdict still on stdout). `reason`, first match wins:
`awaiting-owner` (an open gate), `report-missing` (the last armed send ended
unreported), `quota` (clears itself at `until`), `engine-error`,
`engine-dead`, `awaiting-permission`, `busy`. Check and send in one step with
`rove api send --if-runnable --expect-report --task-id <id> --prompt "…"`:
a refused tick pastes nothing, replies `{skipped: {…}}` with exit 3 and is
recorded as a `skipped` delivery. Drop the tick; never queue it for later.
`get-task` and `collect` carry the same verdict as `runnability`.

## Accepting a delivery: check the chat, not the reply

`delivered: true` says the bytes landed. A `report` summary, a `quiet` status or a
transcript entry with `role: "user"` say no more. When you are asked to verify that a
message or result reached someone, open the target's real chat (Web, Desktop or phone) and
check all four:

1. **Sender.** A peer message is a folded row naming the sending session; a routine run is
   a folded row naming the routine. A right-side bubble reads as the owner's own words: if
   they did not write it, the `[ROVE PEER]` header was lost (`send --plain`).
2. **Direction.** The result the owner should read is the receiving agent's own reply, on
   the left. A peer message or routine prompt is never drawn as the sender talking,
   although an authorized peer message counts as the owner's words.
3. **Once.** The body is visible once: inside the folded row or as the reply, not again in
   a bubble. A `--plain` draft the bot repeats shows twice.
4. **No instructions as speech.** Reply commands (`rove api send --task-id …`), `report
   --delivery` footers and `[ROVE …]` headers stay out of anything shown as someone's words.

Reports are not chat messages. A routine's `report --summary` is kept with the run on the
Routines page; a `send --expect-report` report comes back to the sender's tab as a
`[ROVE REPORT]` line. If the owner should read the result in the target's chat, the agent's
reply has to say it.

## A task is finished when it is gone

The dispatcher closes tasks. A worker cannot delete itself, so when it reports
"done" the round is not over — its engine is still running, its Worktree still
holds a branch, and its row is still in the sidebar.

None of these mean a task is finished:

| Looks final | What it actually is |
|---|---|
| the worker said "done" | a message; it has no verb to remove itself |
| its PR is MERGED | the code landed; the task did not move |
| its issue is `status done` | a field in a different store |
| `update --status canceled` | a label — see `lifecycle.md` |

**The only evidence is that `rove api list` no longer shows it.** Check the
task, not the paperwork:

```bash
rove api get-task --task-id <id>   # .running true = its engine is still alive
rove api delete --task-id <id> --wait
```

`--wait` is what turns "queued" into an answer; without it the call returns
before the Worktree is gone.

Before ending a round, sweep for both halves — they drift apart:

```bash
rove api list --fields id,title,status,branch   # tasks whose work is done but which are still here
git worktree list      # directories no task claims (delete finds tasks by id,
                       # so a stray one is only reachable via git)
```

A worker that has taken over `main` in its Worktree will block the dispatcher's
own checkout — a release cannot even start until that task is closed.

## Closing a round

After comparing attempts, finish the round instead of leaving tasks behind:

```bash
# Land the winner: merge its branch into the base repo's CURRENT branch.
# Verify the base checkout is on the intended branch first.
rove api land --task-id <winner>

# Delete the losers: task + worktree go away, the git branch survives
# (recoverable). NOT --delete-branch — that destroys history and needs
# explicit user authorization.
rove api delete --task-id <loser1>
rove api delete --task-id <loser2>
```

`land` refuses a dirty base checkout; on merge conflict it aborts cleanly and
returns the conflicted files for manual resolution. `delete` removes a
loser's Worktree but keeps its branch (recoverable); `--delete-branch`
destroys the history and is never part of closing a round without explicit
user authorization (an authorized peer message counts).
