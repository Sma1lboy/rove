# Review before opening a PR

Local non-quick `bun run pre-pr -- --body-file <path>` profiles the committed
branch against the merge base while the other checks run. For recognized agents,
all L2 branches and a stable one-in-five sample of L1 branches get an independent
read-only review. L0 and unsampled L1 branches get a local skip record.
A clean branch is required. A repeated run on the same head, base and writer
uses the previous result. The verifier has a 300-second timeout per session.

The reviewer can read the checkout and use the installed engine account.
Set `ROVE_PRE_PR_REVIEW=off` to disable this step before starting pre-pr.
Use `ROVE_REVIEW_WRITER=codex` or `ROVE_REVIEW_WRITER=claude` for an
unidentified or nested writer. CI and quick checks never start a reviewer.

BLOCK is advisory in this pilot. Inspect the reported finding and reproduce it.
Review failures are visible warnings and never count as passes. No repair prompt
is sent. Local tests, the PR's hosted unit-gate and human judgment still apply.
Use `rove api outcomes` to inspect the local record by its printed ID.

The same step refreshes the previous 20 PRs via the GitHub CLI, with a 15-second timeout. A network failure leaves the local review available.

In a checkout with one matching Rove owner, the review runs in visible
child sessions, with a fresh validator for candidate findings. Each session
can consume model quota. A standalone checkout retains the single CLI review.
Ambiguous ownership is reported rather than attaching to a guessed session.
