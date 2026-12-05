---
"@sma1lboy/rove": patch
---

[cli][daemon] Add `rove api spotlight` to mirror a local managed single-repo worktree live into its main repository checkout without changing branches or HEAD, with clean-base preflight guards, `refs/rove/spotlight/baseline` backup, 300ms debounced sync, and lossless restore on `--off`, task deletion, or daemon exit.
