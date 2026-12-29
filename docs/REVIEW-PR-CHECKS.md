# PR checks

Once the session's branch has an open pull request, **Files** shows a **Checks** section: how many checks passed, failed, or are running, and whether the PR can merge.

![Files reads PR checks and review status, surfaces matching action buttons, and writes the agent prompt; of these, only fix failing checks sends without Enter](assets/clients/pr-checks-actions.svg)

- **Log** beside a failed check shows its log.
- **Refresh** re-reads the status now.

The buttons above the file list, which **Diff** also shows when Files is closed, are the next steps for the branch. On a phone they are at the bottom of the screen: the first one is the large button, and the rest are beside it or behind **⋯**. To open a pull request, ask the agent in the chat.

| Button | Shown when | What it does |
|---|---|---|
| **Commit** | There are uncommitted changes | Tells the agent to commit them, right away |
| **Resolve conflicts** | The PR conflicts with its base | Writes a prompt in the agent's input. You press Enter |
| **Address comments** | A reviewer requested changes | Same. The prompt includes the open threads |
| **Fix failing checks** | Checks are failing | Sends the agent the failing checks and their logs |
| **Land into base branch** | GitHub was asked, there is no PR, and the branch has commits to merge | Asks first, then [merges locally](WORKTREES-LAND.md) |
| **Update branch** | The PR is behind its base and nothing else needs fixing | Writes a prompt that merges the base in and pushes. You press Enter |
| **Merge PR** | The PR is open, every check passed, and GitHub reports nothing that blocks merging | Asks first, then merges on GitHub |
| **Archive** | The PR is merged | Hides the session |

**Commit** says **Committing** until the branch has a new commit, then **Committed**. After a reload, or in another browser, the page picks up a commit the agent is still working on, so it is not asked twice. If the agent is in the middle of a turn, the request waits and the button says **Commits after this turn**. If the agent stops without a commit, a line by the button gives the first sentence of its reply, and **Commit** is there to press again.

When an open PR has none of these problems and still cannot merge, **Diff** in the web client says why above the buttons: checks are running, a review is missing, it is a draft, no checks ran, or the repository's rules block it. If the next step is on GitHub, the line links there.

**Merge PR** names the pull request and its target branch, and merges the way the repository merges by default. Rove reads the PR again first. If it has new commits, or a check is no longer passing, nothing is merged and the dialog says so. The button does not show for a PR without checks, or when the session's machine is stale or does not own the branch. On another online machine that owns the branch, it merges from that host with its GitHub sign-in. Rove never turns on auto-merge, and it keeps the branch.

While a session without a PR has **Files** or **Diff** open, Rove asks GitHub again every 30 seconds, so a PR the agent just opened shows up. If GitHub cannot be reached, **Land** still shows, and its confirmation says a PR may exist.

**Fix failing checks** sends right away from every place it appears. If the agent's input already holds text you have not sent, nothing is sent and your text stays as it is. Rove can read that input for Claude Code, Codex and Antigravity sessions on this machine.
