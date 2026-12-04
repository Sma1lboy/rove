# Fork a session with its uncommitted work

Forking clones a session's entire worktree (modified, staged, untracked, and gitignored files) onto a new branch rooted at the original's `HEAD`. Neither side shares state afterwards.

![Forking copy-on-write clones a worktree with modified, untracked, and ignored files onto a new branch, or returns FORK_UNSUPPORTED when cloning is unavailable](assets/sessions/worktree-fork.svg)

```bash
rove api add --fork <task-id> --command claude --prompt "try the other approach"
```

In the TUI and web client, quick-fork (`ctrl+a` `f`) does the same when the base stays on the original branch.

Forks use filesystem copy-on-write clones (APFS, btrfs, XFS) with no full-copy fallback. When cloning is unsupported, or on directory, multi-repo, or remote SSH sessions, `add --fork` fails with `FORK_UNSUPPORTED` and the UI falls back to a normal branch start. In-progress git operations (half-done merge/rebase) are not copied.
