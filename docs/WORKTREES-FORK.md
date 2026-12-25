# Fork a session with its uncommitted work

Forking clones a session's entire worktree (modified, staged, untracked, and gitignored files) onto a new branch rooted at the original's `HEAD`. Neither side shares state afterwards.

![Forking copy-on-write clones a worktree with modified, untracked, and ignored files onto a new branch, or returns FORK_UNSUPPORTED when cloning is unavailable](assets/sessions/worktree-fork.svg)

```bash
rove api add --fork <task-id> --command claude --prompt "try the other approach"
```

In the TUI and web client, quick-fork (`ctrl+a` `f`) does the same when the base stays on the original branch.

Forks use filesystem copy-on-write clones (APFS, btrfs, XFS) with no full-copy fallback. When cloning is unsupported, or on directory or multi-repo sessions, or in a remote SSH workspace, `add --fork` fails with `FORK_UNSUPPORTED` and the UI falls back to a normal branch start. A session whose files are on another registered computer is cloned on that computer: with "Everything there" the new session runs there too, otherwise its agent runs here. In-progress git operations (half-done merge/rebase) are not copied.
