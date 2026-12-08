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

## Tell me on WeChat

Pass `--notify` on create or update to forward each run's response (and runs needing attention) to the bot WeChat is connected to, with the header `[Routine <name> #<run>]`. That bot decides whether to message you. Connect WeChat first with `rove weixin login` and pick its bot ([WeChat](WEIXIN.md)).
