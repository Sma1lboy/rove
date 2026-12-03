---
"@sma1lboy/rove": patch
---

[web] [tui] [cli] **A changed file is listed once** — a file committed on the branch and then edited again used to come back from `worktree-diff` as two entries, so file counts and theme file lists counted it twice. It is now one entry that carries both changes.
