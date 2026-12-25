---
"@sma1lboy/rove": patch
---

[cli][daemon][web][tui] A new tab or conversation in the same worktree starts on the model and reasoning effort of the session it came from, instead of the engine's defaults. Routines keep their effort when they fall back to another engine, at the nearest level it has. `rove api tab-new` and `send --replace` take `--model` and `--effort`, `add --agents` takes a model and effort per engine and no longer fails when one engine has no effort setting, and Claude and Codex bots can have an effort (`rove bot set <id> --effort high`). OMP offers `persistent` and Antigravity offers `none`.
