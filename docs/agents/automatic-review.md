# Optional branch review

`bun run pre-pr -- --body-file <path>` runs the project's checks. It does not
start reviewers, open sessions, or sync review outcomes. No opt-out variable is
needed. Wait for the hosted unit-gate to pass on the PR's current head before
merging.

Use `rove api verify --task-id ID --risk-only` to inspect risk without starting
an engine. To open independent reviewer sessions deliberately, use
`rove api verify --task-id ID` or request review during local land with
`rove api land --task-id ID --verify`. See [verification](../VERIFY.md).

For the previous advisory sampling policy, run
`bun packages/rove/scripts/review-pr.ts origin/main` explicitly from a clean
checkout. This can consume model quota and create persistent reviewer sessions.
Run `bun packages/rove/scripts/review-feedback.ts sync` to refresh hosted
feedback separately.
