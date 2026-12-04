---
"@sma1lboy/rove": patch
---

[daemon] Pressing Ctrl+Z in an engine tab no longer loses the session. The engine now runs as a job of a real interactive shell, the way it would in any terminal: Ctrl+Z suspends it and gives you the prompt, and `fg` brings it back. Before, the tab ended with `session ended (exit 146)` when the engine command was a shell function, or dropped to a new shell where `fg` answered `no current job`. When the engine quits you also stay in that same shell instead of a fresh one. Applies on macOS and Linux with zsh, bash, sh, dash or ksh.
