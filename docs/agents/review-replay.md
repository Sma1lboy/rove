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
