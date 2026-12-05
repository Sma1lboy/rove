---
"@sma1lboy/rove": patch
---

[web][cli] The web Diff panel has a **This turn** scope: it shows only the latest engine turn's changes, read from Rove's per-turn checkpoints, so a mid-session `git pull` or rebase no longer floods the diff. **Pick a turn…** opens any earlier turn. `rove api worktree-diff-file` takes `--scope turn [--turn N]`, and `worktree-refs` lists the turns.
