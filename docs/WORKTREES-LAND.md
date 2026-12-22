# Land a branch

Landing merges a tracked session's branch (`--no-ff`) into the branch currently checked out in the base workspace:

![Landing verifies a clean base checkout and merges with --no-ff, removing the clean worktree on success or aborting cleanly on conflict](assets/sessions/worktree-land.svg)

1. Ensure the base checkout is on the target branch with a clean working tree.
2. Select the worktree and press `l`, then confirm. In the web client, **Land into base branch** is also in **Files**, **Diff** and the session's right-click menu.

The confirmation says how many commits are merged and where, and whether the worktree will be removed or why it stays. If the session has an open pull request, it says that landing merges locally and leaves the pull request open.

Rove refuses if the worktree is untracked, the base is dirty or detached, or the branch has no commits ahead. It checks for conflicts before asking. The web client offers the next step in the same dialog:

| What stops it | What you see | Next step |
|---|---|---|
| The branch conflicts with the base | The conflicting files | **Resolve conflicts** writes a prompt for the agent |
| The work is not committed | The uncommitted files | **Commit** writes a prompt for the agent |
| The base checkout has changes | Its folder and files. Rove does not stash or discard them | Clean it up, then **Check again** |

After landing, the web client offers **Archive**. Opening a landed session does not create its worktree again; **Open worktree** or sending it a message does.

A successful land removes a clean worktree and keeps the git branch. Keep the worktree with `rove api land --remove-worktree=false`. Multi-repo sessions (`add --repo A --repo B`) check every repo first, merge in order, stop at the first conflict, and remove worktrees only after all repos land (`rove api sync` merges each repo's base into its worktree).

## Landing with `--delete-branch`

Before `land --delete-branch` deletes a branch with no other reachable ref (for example after `--strategy squash`), Rove saves its tip to `refs/rove/salvage/<branch>-<timestamp>` (returned as `branchAnchor`):

```bash
git log refs/rove/salvage/<branch>-<timestamp>
git branch <recovered-name> refs/rove/salvage/<branch>-<timestamp>
```

If the worktree could not be removed (dirty tree, ignored work, or `--remove-worktree=false`), the branch is kept too (`branchKept`).
