---
"@sma1lboy/rove": patch
---

[web][tui][cli] Antigravity and Cursor Agent sessions come back in the same conversation after their terminal is lost, for example after a reboot. Before, Rove restarted them as a new, empty conversation. A reopened tab with no conversation id recorded now resumes the newest conversation the engine saved for its worktree, unless another session shares that directory; this also covers Codex. Engines also keep their colours when Rove Desktop was the first thing to start Rove: its helper runs with `NO_COLOR=1`, every engine launched afterwards inherited it, and logos and output turned black and white. No terminal Rove opens inherits `NO_COLOR` or `FORCE_COLOR=0` any more.
