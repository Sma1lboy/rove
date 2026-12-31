# Land a branch

Landing merges a tracked session's branch (`--no-ff`) into the branch currently checked out in the base workspace:

![Landing verifies a clean base checkout and merges with --no-ff, removing the clean worktree on success or aborting cleanly on conflict](assets/sessions/worktree-land.svg)

1. Ensure the base checkout is on the target branch with a clean working tree.
2. Select the worktree and press `l`, then confirm. In the web client, **Land into base branch** is also in **Files**, **Diff** and the session's right-click menu.

The confirmation says how many commits are merged and where, and whether the worktree will be removed or why it stays. Rove asks GitHub about the branch before it shows the confirmation. If there is an open pull request, it says that landing merges locally and leaves the pull request open. If the pull request is already merged, it says how many commits came after it. If GitHub cannot be reached, it says that a pull request may exist.

Once the pull request is merged and the worktree has nothing newer, the session's menu no longer lists **Land into base branch**. **Archive** is the next step.

Rove refuses if the worktree is untracked, the base is dirty or detached, or the branch has no commits ahead. It checks for conflicts before asking. The web client offers the next step in the same dialog:

| What stops it | What you see | Next step |
|---|---|---|
| The branch conflicts with the base | The conflicting files | **Resolve conflicts** writes a prompt for the agent |
| The work is not committed | The uncommitted files | **Commit** tells the agent to commit them, right away |
| The base checkout has changes | Its folder and files. Rove does not stash or discard them | Clean it up, then **Check again** |

After landing, the web client offers **Archive**. Opening a landed session does not create its worktree again; **Open worktree** or sending it a message does.

A successful land removes a clean worktree and keeps the git branch. Keep the worktree with `rove api land --remove-worktree=false`. Multi-repo sessions (`add --repo A --repo B`) check every repo first, merge in order, stop at the first conflict, and remove worktrees only after all repos land (`rove api sync` merges each repo's base into its worktree).

## Landing with `--delete-branch`

Before `land --delete-branch` deletes a branch with no other reachable ref (for example after `--strategy squash`), Rove saves its tip to `refs/rove/salvage/<branch>-<timestamp>` (returned as `branchAnchor`):

```bash
git log refs/rove/salvage/<branch>-<timestamp>
git branch <recovered-name> refs/rove/salvage/<branch>-<timestamp>
```

Rove's own checkpoints do not count as such a ref. `rove api delete --force --delete-branch` saves the tip in the same way and returns it as `branch.branchAnchor`. If the tip cannot be saved, the branch is kept. Commits that only the worktree itself held, such as those on a detached HEAD, are saved when landing removes it (`worktree.salvaged`).

If the worktree could not be removed (dirty tree, ignored work, or `--remove-worktree=false`), the branch is kept too (`branchKept`).
