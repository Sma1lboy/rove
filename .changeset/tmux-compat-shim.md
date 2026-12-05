---
"@sma1lboy/rove": patch
---

[cli] Engine sessions can answer `tmux` calls with Rove split panes: set `terminal.tmuxShim` (or `ROVE_TMUX_SHIM=1`) and `split-window`, `new-window`, `send-keys`, `list-panes`, `kill-pane` and `display-message` open and drive panes in the session instead of needing a real tmux.
