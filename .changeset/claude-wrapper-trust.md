---
"@sma1lboy/rove": patch
---

[cli] A Claude command that switches accounts inside itself, such as a shell function that sets `CLAUDE_CONFIG_DIR`, now starts its first message in a new Rove worktree instead of stopping at "Trust this repository?". Rove used to write the trust to your default account; it now writes it to the account the command really uses, and only for worktrees Rove created. If Rove cannot tell the account, Claude asks and the session shows as waiting. Rove also no longer replaces a Claude config that is a symbolic link or read-only.
