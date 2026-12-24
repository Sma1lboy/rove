# Routines — scheduled agent tasks

> Called Routines in the UI and CLI. The code, RPC names and on-disk file
> still say `automation` — renaming those buys nothing and would need a
> migration of `~/.rove/automations.json`.

> Daemon-owned cron. A schedule + a prompt + a repo (or none); every firing creates a
> fresh task and starts its engine with that prompt — or, with
> `persistentSession`, re-delivers into one standing task.

## What it is

```text
Automation = cron rule + prompt + repo (or no repo)
Firing     = a new Task (worktree + branch + engine session)
           | a delivery into the ONE standing Task (persistentSession)
```

The unit of work is an ordinary Rove task, not a hidden background job. A run
that fired at 09:00 is a task in the sidebar you can open, read, and keep
talking to. That is the whole point of modelling it this way: scheduled work
that produces something you cannot inspect is not worth scheduling.

Typical use: *"every weekday at 09:00, audit the dependencies of this repo and
summarize risky changes."*

## Routines with no project

`repo` is optional. A routine without one (`routine-create --no-repo`, RPC
`automation.create` with `repo` absent) runs in `routineDir(id)` =
`<product home>/.rove/routines/<automation id>/`, keyed by the id so a rename
never moves the cwd. The directory is made at save and again before every
firing that needs it (precheck, script, create, deliver, revive). Its tasks
are `kind: "dir"` tasks (`openDirectoryTask`, so no worktree or branch, and
it never hits the project-eligibility gate that refuses Rove's own state
dirs) with `noProject: true`, and
no project is saved for a `noProject` row even when the directory is a git
root. A standing session carries the `routine` link,
so it reuses and revives in the same directory; a fresh run is an ordinary
row. Both sort into the sidebar's **Ungrouped** group with No folder sessions
(`kind === "dir" && noProject`).

No `baseRef` (refused at save), and `update` cannot add or drop `repo`; the
loader keeps repo-less entries. The default engine skips the per-repo layer.
An existing-tab target only checks that the task exists. Mod run events
omit `repo`.

## Data model

Two records, both in `<ROVE_HOME>/.rove/automations.json` (daemon is the only
writer). Types in [`contracts.ts`](../../packages/rove-daemon/src/daemon/contracts/contracts.ts).

- **`Automation`** — the rule. Optional `schedule` (five-field cron) + `nextRunAt`,
  optional `eventTriggers` (`ci_failed`, `pr_review_requested`, `issue_opened`, `webhook`, `local`, each with optional `filter: { branch?, event?, action? }`),
  optional `webhook` (`{ secret }`), `prompt`, optional `repo`
  (absent = no project, see [above](#routines-with-no-project)),
  optional `vendor` / `baseRef` / `precheck`, `enabled`,
  `missedRunGraceMinutes`, and the standing-session pair `persistentSession` /
  `sessionTaskId` (issue #91). Every rule requires at least one trigger (`schedule`,
  `eventTriggers`, or `webhook`); `automationTriggerMode` derives `schedule` vs `event` vs `hybrid`.
  PR-backed triggers (`ci_failed`, `pr_review_requested`) reuse the daemon PR poller's
  `TaskPRStatus` updates via `automation-events.ts` (`startAutomationEventWatcher`), seeded on
  boot so existing PR states do not replay on restart. `automation-github-poller.ts` covers the
  rest of GitHub without a webhook: one `gh api graphql` search per tick for PRs requesting the
  viewer's review and the viewer's failing PRs, plus `repos/<slug>/events` (with ETag) for each
  repo a routine scopes to. It dedupes by event id and PR URL, persisted in
  `<ROVE_HOME>/.rove/automation-github.json`; event ids are not time-ordered, so it keeps a
  seen set, not a cursor. Types in
  [`automation-contracts.ts`](../../packages/rove-daemon/src/daemon/automations/automation-contracts.ts) and
  [`automation-event-contracts.ts`](../../packages/rove-daemon/src/daemon/automations/automation-event-contracts.ts).
- **`AutomationRun`** — one firing. `scheduledFor` (when it *should* have run),
  `status`, `trigger`, and the `taskId` it produced. A delivered run also
  carries `deliveryId`: its prompt arms a delivery
  ([long-run-controls](./long-run-controls.md)), and the run's `response` and
  `deliveryStatus` are read from that delivery's report, not stored on the
  run. `routine-respond` writes the same report. Runs from before deliveries
  keep their stored `response`. Capped at 100 per automation.

### Run statuses

| Status | Meaning |
|---|---|
| `dispatched` | Task created (or delivered into the standing session), engine started with the prompt |
| `revived` | Standing session whose engine was not running (stopped after its last run), started again in the same worktree on the conversation its tab row holds |
| `skipped_cancelled` | The routine was disabled, edited, deleted, or its runner stopped before delivery. When the daemon stopped, the reason starts with `cut off:` and a scheduled occurrence is due again at the next start (the usual grace window applies) |
| `skipped_precheck` | The precheck said there was nothing to do — **healthy** |
| `skipped_blocked` | Should-run declined the tick: the target task is busy, awaiting the owner, rate limited, … (`blocked` carries the verdict; see `long-run-controls.md` § 2) — no alarm, the cause is already in the Inbox. A firing that would create a fresh task lands here too when the cached quota snapshot says the window is exhausted. `engine-dead` / `engine-error` have no Inbox row of their own and are recorded `dispatch_failed` instead |
| `skipped_missed` | The occurrence was older than the grace window, or the sweep passed over it |
| `skipped_unavailable` | The repo/worktree could not be resolved (or, with no project, the routine directory could not be made) |
| `dispatch_failed` | Task created but its engine did not start, the engine sits at a menu it does not report (login, trust, update; `error` names the highlighted option, and a menu it does report stays `skipped_blocked`), or the daemon stopped while the run was starting and its prompt may not have arrived |
| `ran` | A script routine's command exited 0 |
| `script_failed` | A script routine's command exited non-zero, timed out, could not start or was cut off by a daemon stop (never repeated: it may have done part of its work) |

The "didn't run" reasons are deliberately distinct. Unattended automation
is only trustworthy if a glance tells you whether a human is needed;
`skipped_precheck` and `dispatch_failed` are opposite signals and must not
share a label.

## Standing sessions (issue #91)

`persistentSession` swaps "a task per firing" for one task the schedule keeps
delivering into. It exists because an inspection routine (*is CI worse than last
week?*) is worthless without the previous answer in the same transcript, while a
routine that EDITS code needs the opposite — a fresh branch per run, since a
week of runs on one branch is a branch nobody can land. Hence per-routine, and
off by default.

The four paths one firing can take live in
[`automation-dispatch.ts`](../../packages/rove-daemon/src/daemon/automations/automation-dispatch.ts):

```text
fire → persistentSession?
       ├─ no  → createTask + startTaskSessionWithPrompt        → dispatched
       └─ yes → sessionTaskId resolves to a live, undeleted task?
                ├─ no  → createTask (marked routine) + spawn,
                │        relink sessionTaskId                   → dispatched
                └─ yes → deliverPromptToLiveEngineDetailed
                         ├─ delivered → dispatched
                         └─ no-session→ respawn same worktree   → revived
```

**What continuity actually rests on.** The standing task's `tab-1` row, which
holds the engine's session id. The daemon stops a routine-owned task's engine
when a run's turn ends (`stopIdleRoutineEngine` in
[`delivery-ops.ts`](../../packages/rove-daemon/src/daemon/stores/delivery-ops.ts)), and
the next firing's start reopens that id through `engineResumeArgv`. An engine
with no resume verb, or an id it no longer has, gets a new pinned conversation.
`revived` stays its own status: the engine was started for this run.

**Self-healing.** A `sessionTaskId` whose task was deleted, is mid-deletion, or
lost its worktree resolves to null, and the firing rebuilds and relinks. Without
that, one deleted task would wedge the routine forever — and a wedged schedule
looks exactly like a quiet one.

**In the sidebar.** Every task a firing makes, standing or fresh, carries `Task.routine`, and neither the
TUI sidebar nor the web rail lists it ([`project-groups.ts`](../../packages/rove/src/tui/panes/sidebar/project-groups.ts),
web `railRows`): schedule output never competes with tasks a human opened. A run's task stays openable
from the Routines page (`enter` opens the latest run, a click opens any recent one) and reachable from the
Inbox — hiding a ROW, not a task. A project left with no other task once the runs are gone has no
header.

## Scheduling

`nextRunAt` is an **absolute timestamp on disk**, never an in-memory timer.
That single decision answers the restart question: a daemon that restarts (or
was down for a day) re-discovers every armed schedule on its first sweep, with
no re-arm pass. Same shape as `Task.quotaResume` and `TaskDeletionState`.

The sweep ([`automation-runner.ts`](../../packages/rove-daemon/src/daemon/automations/automation-runner.ts))
runs every 60s, and like the quota-resume runner it is **not** gated on
`hasSubscribers` — a schedule that requires an audience is not a schedule.

Cron parsing is hand-rolled ([`cron.ts`](../../packages/rove-daemon/src/daemon/automations/cron.ts)),
pure JS, no dependency: the repo has no scheduling deps and `bun build --compile`
bans native addons. Two functions, and the second is the interesting one:

- `nextCronAfter(expr, after)` — advance past a firing (strictly after, or the
  sweep would re-fire what it just ran)
- `latestCronAtOrBefore(expr, now, notBefore)` — *what should have run by now*,
  which is the question missed-run compensation actually asks

Day matching follows the Vixie rule: with BOTH day-of-month and weekday
restricted they are OR'd (`0 0 1 * MON` = the 1st **or** any Monday); a field starting
with `*`, steps included, is unrestricted and ANDs with the other.

### Missed runs

Daemon down at 09:00, back at 09:20, grace 60m → the occurrence runs late.
Back at 14:00 → `skipped_missed`.

Only the **most recent** missed occurrence is ever considered. Three days
offline produces one run, not three — a stampede at boot is worse than a gap.

## Precheck

```bash
--precheck "git log --since=24.hours --oneline | grep -q ."
```

Runs in the repo through the login shell before the engine starts. Exit 0
proceeds; anything else — non-zero, timeout, spawn failure — skips **without
creating a task**.

This is the cost control. The dominant waste in scheduled agent work is firing
on time when nothing changed: the engine still boots, reads the repo, and burns
a turn to conclude "nothing to do". A shell command answers that for free.

Failing closed is deliberate. A broken precheck must not silently degrade into
"run every time", which is exactly the cost it exists to avoid. `automation-run-now`
skips the precheck entirely — asking for it by hand IS the answer.

A precheck that a stopping daemon cuts off has not answered. It is recorded
`skipped_cancelled`, never `skipped_precheck`, and the next precheck does not
see it as the previous result.

## Daemon lifetime

Rove's daemon normally self-stops 3s after the last GUI detaches. **An enabled
automation holds it open** (`DaemonLifetime.keepAlive`), because a schedule that
only fires while someone is watching Rove is not a schedule.

The hold is opt-in by construction — the user created the automation — and
releases when the last one is deleted or disabled, restoring ordinary idle
shutdown. `daemon.status` reports `automationHold` so a daemon staying up for a
schedule does not read as a leak.

Releasing needs an explicit nudge: arming is otherwise driven only by GUI
disconnects, so deleting the last automation after the GUI already left would
leave nothing to notice. Every automation mutation calls
`lifetime.reevaluateIdle()`.

## TUI

`ctrl+a` `2` (or clicking the sidebar rail) points the content pane at the
Routines page. It is the triage half of the feature:
what is scheduled, when each fires next, and what the last runs did. The header
says whether an enabled automation is currently holding the daemon open.

`j`/`k` move, `n` creates one, `e` pauses/resumes, `s` runs one now (skipping
its precheck), `d` deletes, `enter` opens the task from the most recent run,
`r` refreshes.

`n` opens ONE card with Tab between its four fields (name → repo → prompt →
schedule), replacing the four chained single-field prompts it started as. A
schedule is a set of decisions you make together — the cron you want depends on
what the prompt does — and a chain of prompts has no way back to reconsider a
step. The schedule field carries a live preview ("weekdays at 09:00 · in 23h"),
because cron is the one input you cannot verify by re-reading it. The repo
picker offers your saved projects; `esc` aborts the whole card. A precheck is
CLI-only — it is the one field that is genuinely optional.

## CLI

```bash
rove api routine-create --repo . --name "weekday audit" \
  --prompt "Audit dependencies and summarize risky changes." \
  --schedule "0 9 * * MON-FRI" \
  --precheck "gh pr list --json number -q '.[0].number'"

rove api routine-list
rove api routine-runs --id <id>
rove api routine-run-now --id <id>
rove api routine-update --id <id> --enabled false
rove api routine-delete --id <id>
```

Full flag list: `rove api schema --group routine`. (The group is named for the
UI vocabulary, not the on-disk `automation` one.)

## Prompt delivery

The prompt rides the engine's **own argv** via `taskEngineLaunch`'s
`promptIntent` — it is part of the spawn, not a paste that follows it. A cold
engine TUI can swallow a raced paste, and an unattended run has nobody watching
to retype it.

The intent is `{kind: "new-task", prompt}`, not `explicit`: the runner creates
the task immediately ahead of this call, so the firing's first prompt gets the
branch-rename coda every other new-worktree entry point gets
([`daemon-session-adapter.ts`](../../packages/rove/src/core/daemon-session-adapter.ts)).
Paste-delivery vendors (kimi) are the exception — their prompt rides outside
argv and is typed once the engine is up.

## Not implemented

- Moving a quota-skipped firing onto the reset time. A firing that would
  create a fresh task reads the engine's cached quota snapshot and records
  `skipped_blocked` when the window is exhausted (an unknown quota does not
  skip); the occurrence is dropped, not deferred.
- Timezones (the daemon host's local time)
- Cost attribution per run, remote/SSH execution targets
