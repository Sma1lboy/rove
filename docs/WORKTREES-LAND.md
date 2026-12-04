# Land a branch

Landing merges a tracked session's branch (`--no-ff`) into the branch currently checked out in the base workspace:

![Landing verifies a clean base checkout and merges with --no-ff, removing the clean worktree on success or aborting cleanly on conflict](assets/sessions/worktree-land.svg)

1. Ensure the base checkout is on the target branch with a clean working tree.
2. Select the worktree and press `l`, then confirm.

Rove refuses if the worktree is untracked, the base is dirty or detached, or the branch has no commits ahead. On conflict, Rove aborts the merge and lists conflicting paths.

A successful land removes a clean worktree and keeps the git branch. Keep the worktree with `rove api land --remove-worktree=false`. Multi-repo sessions (`add --repo A --repo B`) check every repo first, merge in order, stop at the first conflict, and remove worktrees only after all repos land (`rove api sync` merges each repo's base into its worktree).

## Landing with `--delete-branch`

Before `land --delete-branch` deletes a branch with no other reachable ref (for example after `--strategy squash`), Rove saves its tip to `refs/rove/salvage/<branch>-<timestamp>` (returned as `branchAnchor`):

```bash
git log refs/rove/salvage/<branch>-<timestamp>
git branch <recovered-name> refs/rove/salvage/<branch>-<timestamp>
```

If the worktree could not be removed (dirty tree, ignored work, or `--remove-worktree=false`), the branch is kept too (`branchKept`).
