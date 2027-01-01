# Events and webhooks

Trigger routines from GitHub webhooks, PR or CI events, or local scripts instead of waiting for a cron schedule.

![Webhooks, daemon PR and CI pollers, and local routine-emit calls converge through event filters and precheck before starting a run](assets/automation/routines-events.svg)

## Event-driven routines

Omit `--schedule` to create a pure event-driven routine, or combine `--schedule` and `--event`:

| Event source | Fires when | Filters |
|---|---|---|
| `ci_failed` | Checks fail on a session's PR, or on any open PR you authored ([GitHub polling](#github-events-without-a-webhook)) | `--event-branch` |
| `pr_review_requested` | A session's PR enters review or gets changes requested, or someone requests your review on any PR | `--event-branch` |
| `issue_opened` | An issue opens in the routine's GitHub repo (polled or webhook), or `routine-emit` | `--event-action`, `--event-branch` |
| `webhook` | Any signed POST to `/hooks/routines/<id>`, or, with `--event-name`, a matching GitHub event in the routine's repo | `--event-name`, `--event-action`, `--event-branch` |
| `local` | Local script calls `rove api routine-emit` | `--event-name`, `--event-action`, `--event-branch` |

```bash
rove api routine-create --repo . --name "Fix red CI" \
  --event ci_failed --event-branch "release/*" \
  --prompt "Inspect the failing PR checks and open a fix."

rove api routine-emit --repo . --event deploy.finished --branch main --detail "v1.4.2"
rove api routine-list --mode event
```

Prechecks and scripts receive `ROVE_EVENT_KIND`, `ROVE_EVENT_NAME`, `ROVE_EVENT_ACTION`, `ROVE_EVENT_BRANCH`, `ROVE_EVENT_URL`, and `ROVE_EVENT_SUMMARY`.

## GitHub events without a webhook

The daemon polls GitHub with the machine's `gh` login, about once a minute, whenever an enabled routine needs it. There is nothing to configure per repo, and no public address is needed.

- **Your account, every repo:** `pr_review_requested` fires when a PR newly asks for your review. `ci_failed` fires when checks go red on an open PR you authored, once per head commit. PRs that a Rove session already tracks are left to the session's own poller, so they do not fire twice. The session's poller follows the same rule: a PR counts once, even when several sessions list it or its session is archived, and running the checks of a commit again does not fire again.
- **The routine's repo:** with `--repo` pointing at a GitHub checkout, `issue_opened` and `webhook` triggers with `--event-name` read that repo's activity. The names match GitHub webhooks: `issues`, `pull_request`, `release`, `create`, `push`, `issue_comment`, `pull_request_review`. `create` and `delete` carry the ref type (`tag` or `branch`) as their action. A `webhook` trigger without `--event-name` only fires on a real POST.

A routine whose `--repo` is a GitHub checkout only sees events from that repo. A routine with `--no-repo`, or one whose repo has no GitHub remote, sees account events from every repo.

```bash
# PRs that ask for my review, any repo
rove api routine-create --no-repo --name "Review desk" --event pr_review_requested \
  --prompt "Get the PR ready for me to review."

# PRs opened by anyone, and new releases or tags, in this repo
rove api routine-create --repo . --name "PR watch" \
  --event webhook --event-name pull_request --event-action opened --prompt "Look at the new PR."
rove api routine-create --repo . --name "Release notes" \
  --event webhook --event-name create --event-action tag --prompt "Write release notes for the new tag."
```

Each event fires once. The daemon remembers which events it has handled in `<home>/.rove/automation-github.json`, so restarts do not replay them. The first poll for a new routine records what already exists without firing. After the daemon was down, events from the last 24 hours are caught up. A routine that receives real GitHub webhook deliveries is not polled, so you can still use a webhook where you want it.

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
