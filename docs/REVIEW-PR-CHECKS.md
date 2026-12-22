# PR checks

Once the session's branch has an open pull request, **Files** shows a **Checks** section: how many checks passed, failed, or are running, and whether the PR can merge.

![Files reads PR checks and review status, surfaces matching action buttons, and writes the agent prompt; only fix failing checks sends without Enter](assets/clients/pr-checks-actions.svg)

- `[ log ]` beside a failed check shows its log.
- `[ refresh ]` re-reads the status now.

The buttons above the file list, which **Diff** also shows when Files is closed, are the next steps for the branch.

| Button | Shown when | What it does |
|---|---|---|
| **Commit** | There are uncommitted changes | Writes a prompt in the agent's input. You press Enter |
| **Create PR** | There is no PR yet | Same |
| **Resolve conflicts** | The PR conflicts with its base | Same |
| **Address comments** | A reviewer requested changes | Same. The prompt includes the open threads |
| **Fix failing checks** | Checks are failing | Sends the agent the failing checks and their logs |
| **Land into base branch** | There is no PR and the branch has commits to merge | Asks first, then [merges locally](WORKTREES-LAND.md) |
| **Archive** | The PR is merged | Hides the session |

**Fix failing checks** sends right away from every place it appears. If the agent's input already holds text you have not sent, nothing is sent and your text stays as it is. Rove can read that input for Claude Code, Codex and Antigravity sessions on this machine.
