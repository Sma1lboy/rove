# Run outcomes and reports

Every routine run records its dispatch status and watches its delivery id so silent failures surface in your Inbox.

![A routine delivers a prompt with a delivery id, ending as reported via rove api report, quiet if it finishes silently, or missing with an Inbox alert after failure or 10 minutes idle](assets/automation/routines-reports.svg)

## Run outcomes and reports

| Status | Meaning |
|---|---|
| `dispatched` | Prompt started a new session or delivered to a live one |
| `revived` | Standing session restarted its stopped engine in place |
| `skipped_precheck` | Precheck returned non-zero (healthy) |
| `skipped_blocked` | Target is busy, rate-limited, or waiting on you |
| `skipped_missed` | Run missed its grace window (`--grace`) |
| `skipped_cancelled` | Routine was paused, edited, or deleted before delivery, or the daemon stopped first (`cut off: …`) |
| `skipped_unavailable` | Workspace or target session is missing (**needs you**) |
| `dispatch_failed` | Engine failed to start or sits at a login, trust or update menu (the reason names the highlighted option), bound tab is dead, or the daemon stopped mid-start (**needs you**) |

A scheduled run that the daemon cuts off during its precheck starts again when the daemon is back, if it is still inside `--grace`. A script that was already running is recorded `script_failed` and does not run again.

Rove prefixes each delivered prompt with `[ROVE ROUTINE]` and a delivery id (`d-<n>`). When the agent has something to report or is blocked, it runs:

```bash
rove api report --delivery d-41 --outcome done --summary "Updated 3 dependencies."
rove api report --delivery d-41 --outcome blocked --summary "CI failed" --next "retry after revert"
```

- A run that finishes without calling `report` becomes `quiet` with no Inbox alert.
- A failed turn or 10 minutes with no activity marks the delivery `missing` and raises an Inbox item.
- `report` summaries cap at 32,000 characters and show in the Routines detail panel and Inbox.

Transient network or 5xx turn failures allow the next scheduled run to retry; other failures hold until you dismiss the Inbox alert or click **Run now**.

## Tell me on WeChat

Pass `--notify` on create or update to forward each run's response (and runs needing attention) to the bot WeChat is connected to, with the header `[Routine <name> #<run>]`. That bot decides whether to message you. Connect WeChat first with `rove weixin login` and pick its bot ([WeChat](WEIXIN.md)).

WeChat only lets a bot reply within 24 hours of your last message. To reach your phone without that window, end the routine's prompt or script with `rove api notify --title "<summary>" --push`, which arrives as a Web Push notification ([Phone](WEB-PHONE.md)).

## Retries and pauses

A missing routine report, failed dispatch, unavailable target, failed script or explicit `failed` report counts as a failure. The Inbox keeps one entry per routine and counts consecutive identical errors. Individual runs and deliveries keep their history. A missing routine report allows another attempt. A missing report from an armed `send` still needs a late report or dismissal.

Automatic attempts wait 5, 15 and then 60 minutes, using the first scheduled tick or event at or after the retry minute. A successful script, `done` report or quiet turn restores the normal schedule. Skips leave the count alone. After four failures Rove pauses the routine and sends one error notice with the reason to attached clients. **Run now** bypasses the wait. When it fails it counts toward the four, but it sets no wait and moves no scheduled run. Re-enabling the routine clears the streak.

An engine usage limit appears as `rate-limited` and raises no Inbox alert. Rove uses the reset time in the engine message or its quota probe to schedule a continuation in the live session. If no reset time is available, use `rove api resume-quota --task-id <id>` once quota returns. Billing errors still require attention. If the engine still shows a menu at that time, such as Claude's "Stop and wait for limit to reset", nothing is typed: the Inbox says so once and Rove tries again every minute until the menu is answered.
