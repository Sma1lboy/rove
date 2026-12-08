---
"@sma1lboy/rove": patch
---

[daemon] A session whose worktree landed on a folder an earlier, deleted session had used no longer skips `.rove/init.sh`: it used to start with stale or missing dependencies, sometimes after a two-minute wait. The first engine start in each worktree you already have runs the script once more.
