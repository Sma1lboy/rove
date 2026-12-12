# Replay merged reviews

Run `bun packages/rove/scripts/replay-reviews.ts origin/main 500 > /tmp/reviews.json`
from the repository root with full history. Pin the ref to a commit for a repeatable run.
The report includes the requested and observed counts. It walks first-parent subjects
ending in a pull request number and compares each commit to its own first parent.
It reads Git objects without checking them out, executing historical code or calling a model.

Each row shows the current risk policy and changes to the set of undocumented
CLI error codes. This uses the same scanner as the live contract test. An
unrelated PR that inherits a missing code gets no blame. A resolution can be
documentation or removal of the code. An empty result says nothing about
unrelated regressions. These rows stay separate from live model reviews.

At `37677396a6f` the last 500 PRs included 151 L0, 191 L1 and 158 L2 changes.
Three L2 changes introduced missing codes. The following pairs are a small
regression set for evaluating new checks.

| Introduction | Resolution | Missing codes |
| --- | --- | ---: |
| #2789 | #2799 | 1 |
| #3178 | #3177 | 4 |
| #3236 | #3243 | 4 |

## Propose a regression test

Run `bun packages/rove/scripts/propose-guard.ts --preview` to replay the last
500 PRs. The first supported pattern is missing CLI error documentation.
Two distinct introductions must each have a later repair. The generator
checks the old and repaired contract, extracts one literal example per PR
as data and builds a test that rejects the omission and accepts the repair.
No model text or historical code runs. A published guard suppresses duplicates.

Use a fresh Rove worktree-only checkout on `test/replay-*` based on origin/main.
From its root, run the same command with `--write` to create and test locally,
or `--publish TASK_ID` to also commit, run pre-pr, push and open a PR.
Choose one mode per checkout. If main moves, publication stops for review.
Wait for the hosted unit-gate to succeed before merging. No schedule is installed.
