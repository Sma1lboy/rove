# Detach, reattach and end

Leaving the TUI or losing SSH detaches your viewport while the PTY host keeps every engine process and scrollback ring alive.

![Detaching the TUI or dropping SSH leaves the engine running in the PTY host, logging Inbox alerts and replaying the 512 KiB scrollback ring on reattach](assets/sessions/detach-survives.svg)

## Detaching and reattaching

There is no separate detach command. Pressing `ctrl+q` twice, closing your terminal, or losing SSH detaches while engines keep running. Run `rove` again to reattach.

Multiple clients can attach at once: terminal output mirrors to all of them, while focus, scroll position, and unsent drafts stay local to each client. On resize, the last attach wins.

## What ends a session

- **Exiting the engine CLI** drops that tab back to its login shell with the same PTY and scrollback intact.
- **Exiting the shell** closes an extra tab. If it was the session's only tab, Rove opens a fresh engine tab so you still have a working slot.
- **Closing a tab** kills its PTY and drops its frozen screen. Closing the last tab leaves the session with zero tabs; press `enter` to reopen one (or `ctrl+t` for a new session). Enable `sidebar.archiveOnLastTabClose` in **Settings → General → Sidebar** to archive a worktree session when `ctrl+w` closes its last tab (with an Undo toast).
- **Deleting a session** kills all its tabs and removes the session record.
- **`F5`** confirms, kills, and replaces only the active terminal PTY. On a session that runs on another machine it reconnects and ends nothing.

## Notifications while detached

The daemon records completions, failures, rate limits, and permission prompts in the Inbox even when no client is open. Terminal notifications (OSC 9) only fire while a TUI or active SSH terminal is attached.

## Tabs and splits

Rove saves each session's tab list, split tree, and custom tab names across restarts. Creating a split (`ctrl+\` or `ctrl+=`) starts a login shell in the same worktree; only the original leaf runs the engine unless you start another one yourself.

## Scrollback

- **Reattach replay:** the PTY host keeps ~512 KiB of recent output per session in memory and freezes snapshots periodically (at most 60 seconds behind on a sudden crash).
- **Scrollback depth:** configure `terminal.scrollbackRows` in **Settings → General → Terminal** (default `1000` rows; applies to new terminals).
- **Exit diagnostics** in `~/.rove/pty-exits.json` retain up to 50 unexpected exits with up to 40 plain-text lines each. A separate allowance keeps up to 50 requested closes, including bot updates, with a reason and no terminal output.
