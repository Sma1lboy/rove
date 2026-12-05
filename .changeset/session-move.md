---
"@sma1lboy/rove": patch
---

[machines] New `rove api session-move --task-id ID --to <machine|local>` moves a stopped single-repo session between this machine and a registered one: its unpushed commits, its uncommitted and untracked files, and (for Claude) its conversation, so the session picks up where it left off there. `--dry-run` checks first; the source stays unless `--delete-source`, which runs only after the target matches.
