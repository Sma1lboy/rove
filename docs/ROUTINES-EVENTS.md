# Events and webhooks

Trigger routines from GitHub webhooks, PR or CI events, or local scripts instead of waiting for a cron schedule.

![Webhooks, daemon PR and CI pollers, and local routine-emit calls converge through event filters and precheck before starting a run](assets/automation/routines-events.svg)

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
