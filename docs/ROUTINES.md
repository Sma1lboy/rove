# Routines

Run prompts or shell scripts automatically on a schedule or when events arrive. Every engine run is a normal Rove session you can open, inspect, and continue.

**Routines launch agents or shell commands unattended under your account.** While any routine is enabled, the daemon stays awake after you close Rove.

![The Routines page: three scheduled prompts with their repo, cron expression and next run, and the selected routine's prompt, precheck and run history in the detail box below](assets/routines.png)

## Create your first routine

### From the TUI or web

1. Press `ctrl+a` `2` (or click **Routines** in the sidebar) to open the page.
2. Press `n` (or click **New routine**). Fill in **name**, **workspace**, **deliver to**, **prompt**, and either a **schedule** (cron) or an **event** trigger.
3. Press `s` (or click **Run now**) to test it once right away without shifting the next scheduled run.
4. Press `enter` (or click a run) to open the session it created.

![The New routine composer: name, repo picker and prompt above five labelled cron cells, with the hour cell selected and the schedule restated underneath as "weekdays at 12:00 · in 2d · Mon 12:00"](assets/routines-composer.png)

The web detail panel lets you change engine, model, and effort via **Change**. All other edits (`--precheck`, `--base-branch`, `--grace`, `--persistent-session`, `--new-conversation`, `--disabled`) use `rove api routine-update`.

![Walking the routines, pausing one, and composing a new one as the cron preview follows each cell](assets/routines.gif)

<video controls playsInline preload="metadata" poster="assets/routines.png" style={{ width: "100%" }}>
  <source src="assets/routines.mp4" type="video/mp4" />
  Your browser cannot play this video. [Download the full-quality MP4](assets/routines.mp4).
</video>

### From the CLI

```bash
rove api routine-create --repo . \
  --name "Nightly dependency audit" \
  --prompt "Audit dependencies for advisories and open a branch with safe upgrades." \
  --schedule "0 3 * * *" \
  --precheck "git log --since=24.hours --oneline | grep -q ."

rove api routine-list
rove api routine-run-now --id <id>          # runs now, skips precheck
rove api routine-runs --id <id>             # run history, newest first
```

Pass `--prompt-file -` with a single-quoted heredoc when your prompt contains backticks or `$vars`.

Use `--no-repo` instead of `--repo` for routines without a repository (such as a morning summary). Each run works in `<home>/.rove/routines/<id>/` with no worktree or branch.

Pin an engine, model, or reasoning level with `--vendor`, `--model`, and `--effort` (clear pins with `--model ''` / `--effort ''`). Full flag list: `rove api schema --group routine` or [rove api](API.md#routine).

## Manage routines

Keys on the Routines page: `j`/`k` move, `n` create, `e` pause or resume, `s` run now, `d` delete, `r` refresh, `enter` open the latest run's session, `esc` or `q` close.

**Deleting a routine deletes its run history (capped at 100 runs) but keeps any sessions it already created.** Routine sessions stay out of the sidebar; list their ids with `rove api routine-runs --id <id>` before deleting if you want to remove them with `rove api delete --task-id <id>`.

## Schedule syntax

Five-field cron in the **daemon host's local time** (minute, hour, day of month, month, day of week `0-7` or `SUN-SAT`):

| Expression | Fires |
|---|---|
| `0 3 * * *` | Every day at 03:00 |
| `0 9 * * MON-FRI` | Weekdays at 09:00 |
| `0 4 * * MON` | Mondays at 04:00 |
| `*/30 * * * *` | Every 30 minutes |

When both day-of-month and weekday are set, either match triggers (Vixie cron).

## Precheck

```bash
--precheck "git log --since=24.hours --oneline | grep -q ."
```

Runs through your login shell in the workspace **before** starting an engine. Exit `0` proceeds; any non-zero exit or timeout (`--precheck-timeout`, default `120` s, clamped `1`–`600` s) skips the run (`skipped_precheck`) without creating a session. **Run now** skips the precheck.

## Script routines: no engine at all

```bash
rove api routine-create --repo . --name janitor --schedule "0 * * * *" \
  --script "./scripts/janitor.sh" --notify
```

Runs a shell command instead of an engine (no session or worktree). Exit `0` records `ran`; anything else records `script_failed` and raises an Inbox alert. The last 4,000 characters of stdout become the run's response. Default timeout is `120` s (`--script-timeout`, max `600` s). `--precheck` still works; engine flags (`--vendor`, `--model`, `--effort`, `--persistent-session`, `--target-*`) are refused.

## Tell me on WeChat

Pass `--notify` on create or update to forward each run's response (and runs needing attention) to your WeChat agent with the header `[Routine <name> #<run>]`. Your WeChat agent decides whether to message you. Connect WeChat first with `rove weixin login` ([WeChat](WEIXIN.md)).

## Run outcomes and reports

| Status | Meaning |
|---|---|
| `dispatched` | Prompt started a new session or delivered to a live one |
| `revived` | Standing session restarted its stopped engine in place |
| `skipped_precheck` | Precheck returned non-zero (healthy) |
| `skipped_blocked` | Target is busy, rate-limited, or waiting on you |
| `skipped_missed` | Run missed its grace window (`--grace`) |
| `skipped_cancelled` | Routine was paused, edited, or deleted before delivery |
| `skipped_unavailable` | Workspace or target session is missing (**needs you**) |
| `dispatch_failed` | Engine failed to start or bound tab is dead (**needs you**) |

Rove prefixes each delivered prompt with `[ROVE ROUTINE]` and a delivery id (`d-<n>`). When the agent has something to report or is blocked, it runs:

```bash
rove api report --delivery d-41 --outcome done --summary "Updated 3 dependencies."
rove api report --delivery d-41 --outcome blocked --summary "CI failed" --next "retry after revert"
```

- A run that finishes without calling `report` becomes `quiet` with no Inbox alert.
- A failed turn or 10 minutes with no activity marks the delivery `missing` and raises an Inbox item.
- `report` summaries cap at 32,000 characters and show in the Routines detail panel and Inbox.

Transient network or 5xx turn failures allow the next scheduled run to retry; other failures hold until you dismiss the Inbox alert or click **Run now**.

## Deliver into an existing conversation

Send a routine's prompts into a specific tab you already have open (get its id from `rove api get-task --task-id <id>`):

```bash
rove api routine-create --repo . --name "Check progress" \
  --schedule "*/15 * * * *" --prompt "Report progress." \
  --target-task TASK_ID --target-tab tab-2
```

**Delivery pastes and submits unconditionally into that tab.** Clear the binding with `--target-task '' --target-tab ''`. Bound routines cannot set `--vendor`, `--model`, `--effort`, `--base-branch`, or `--persistent-session`. If the tab is missing or its engine exited, the run records `dispatch_failed` without creating a replacement.

## Standing sessions and cleanup

By default, each run creates a fresh worktree and deletes the session after a clean (`done` or `quiet`) run (uncommitted changes are saved to `refs/rove/salvage/…`, branches stay intact). Runs that report `partial`, `blocked`, or `failed` keep their session.

Use `--persistent-session` to reuse one session across runs instead (best for monitoring, not code edits):

```bash
rove api routine-create --repo . --name "CI trend" \
  --prompt "Compare this week's CI times with last week." \
  --schedule "0 9 * * MON-FRI" --persistent-session
```

Between runs, Rove stops the engine and resumes its conversation on the next run (`revived`). Add `--new-conversation` with `--persistent-session` to keep the same worktree but start a fresh conversation each run. Changing engine pins on a standing routine starts a new standing session on the next run and leaves the old one untouched.

## Event-driven routines

Omit `--schedule` to create a pure event-driven routine, or combine `--schedule` and `--event`:

| Event source | Fires when | Filters |
|---|---|---|
| `ci_failed` | PR checks fail (daemon poller or webhook) | `--event-branch` |
| `pr_review_requested` | PR enters review or changes requested | `--event-branch` |
| `issue_opened` | GitHub `issues.opened` webhook or `routine-emit` | `--event-action`, `--event-branch` |
| `webhook` | Any signed POST to `/hooks/routines/<id>` | `--event-name`, `--event-action`, `--event-branch` |
| `local` | Local script calls `rove api routine-emit` | `--event-name`, `--event-action`, `--event-branch` |

```bash
rove api routine-create --repo . --name "Fix red CI" \
  --event ci_failed --event-branch "release/*" \
  --prompt "Inspect the failing PR checks and open a fix."

rove api routine-emit --repo . --event deploy.finished --branch main --detail "v1.4.2"
rove api routine-list --mode event
```

Prechecks and scripts receive `ROVE_EVENT_KIND`, `ROVE_EVENT_NAME`, `ROVE_EVENT_ACTION`, `ROVE_EVENT_BRANCH`, `ROVE_EVENT_URL`, and `ROVE_EVENT_SUMMARY`.

## Fire it from a webhook

Enable `--webhook` (or `--event issue_opened` / `--event webhook`) to fire when a signed POST reaches `rove --web`:

```bash
rove api routine-create --repo . --name "Issue triage" \
  --event issue_opened --persistent-session \
  --prompt "Triage the newly opened issue."
```

The response includes `.webhook.secret`. In GitHub repository settings, add a webhook:

- **Payload URL:** `https://<your --public-host>/hooks/routines/<id>`
- **Content type:** `application/json`
- **Secret:** the returned secret

Rove verifies `X-Hub-Signature-256`, replies `202` immediately, and runs in the background. Non-GitHub POSTs (without `X-GitHub-Event`) include up to 16,000 characters of body wrapped as untrusted external input. Prechecks receive `ROVE_WEBHOOK_EVENT` and `ROVE_WEBHOOK_ACTION`. Pass `--webhook false` to revoke the secret.

## Let an outside agent post to it: the inbox

Receive end-to-end encrypted messages from external agents or CI through Rove's relay (`rove --web` must be running; no public host needed).

**Tokens created with `--agent` or `--to routine:<id>` can start sessions on this computer automatically.** Without `--agent`, incoming messages only display under **External messages** and never start an agent.

```bash
rove inbox token add --name "Grok Bot" --rate 2/s --burst 5 --daily 200 --expires 30d
```

This prints the inbox URL, public key, one-time token, a test command, and a ready-to-paste prompt for the sending agent (also available in **Settings → Connectors → Inbox**).

| `kind` | What happens |
|---|---|
| `notify` (default) | One row per token until you click **give to an agent** |
| `agent` | Starts your default engine (or `--to routine:<id>`) in `<home>/.rove/inbox`, marked untrusted |

Messages render as Markdown and can include up to 4 pictures (`--image`, PNG/JPEG/GIF/WebP; 1 MB max per request / ~700 KB for images, 4 MB/hour per token).

```bash
rove inbox token list
rove inbox token revoke grok-bot
rove inbox rotate                    # new address and key; tokens stay
rove inbox send <url> --pubkey <key> --token <token> --text "Build passed" --image shot.png
```

HTTP responses to senders: `202` delivered, `404` `rove --web` offline (not queued), `401` bad/expired token or stale timestamp (>5 min), `413` over 1 MB or unsupported image, `429` rate/hourly/daily cap hit, `409` target routine paused or deleted.

## Start a session later

In the web client's **New session**, open `⋯` → **Start later…**, enter a time (`22:30`, `9pm`, `tomorrow 9:00`, `+30m`, `+2h`), and click **Start later**. Nothing is created until that time. Pending starts appear under **LATER** on the Routines page with a **cancel** button.

## Missed runs and limits

- Schedules persist on disk. After downtime, only the **most recent** missed occurrence runs, and only within `--grace` minutes; older runs record `skipped_missed`.
- Pausing suppresses runs without recording `skipped_missed`.
- Limits: schedules use host local time (no timezone field), no per-run cost attribution, and no remote/SSH execution target.

## See also

- [rove api](API.md#routine)
- [The TUI](TUI.md#routines-ctrla-2)
- [Concepts](CONCEPTS.md)
