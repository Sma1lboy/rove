---
"@sma1lboy/rove": patch
---

[tui] The New session dialog now accepts a folder that is not a git repository. The session runs in the folder itself, with no worktree or branch, the same as `rove api add --repo <folder>`. Before, the dialog refused and told you to run `git init`.
