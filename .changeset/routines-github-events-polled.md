---
"@sma1lboy/rove": patch
---

[daemon][cli] Routines can react to GitHub without a webhook or a public address. Rove now checks GitHub with your `gh` login about once a minute. `pr_review_requested` fires when someone asks for your review on any PR. `ci_failed` fires when checks fail on any PR you opened, including PRs opened outside Rove. A routine tied to a GitHub repo can also fire on new issues, new PRs, releases and tags in that repo (`--event webhook --event-name release`). Each event fires once, and a daemon restart does not fire it again.
