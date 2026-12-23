---
"@sma1lboy/rove": patch
---

[web][cli][tui] A Windows computer or a sandbox comes back online within seconds after Rove's web server restarts. It could stay offline until something else reached it. `rove api land` and `rove api sync`, and the same actions in the TUI menu, now work on a session whose agent runs here and whose files are on another computer: the branch is pushed from there and a pull request opened. When that is not possible, the message says why and where to finish.
