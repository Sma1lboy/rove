# Daemon, PTY host and files on disk

Rove splits UI, state, and live terminals into three processes so closing a client or restarting the daemon leaves running engines untouched.

![TUI, Web, and rove api connect over Unix sockets to the Daemon for state and the PTY host for live engine processes](assets/sessions/processes.svg)

## Daemon and PTY host

Rove splits into three processes so running sessions survive UI disconnects:

```mermaid
flowchart LR
  TUI["Rove (TUI)"] --> D["Daemon"]
  API["rove api"] --> D
  TUI --> P["PTY Host"]
  API --> P
  D --> IDX["Session index + worktrees"]
  P --> E["Engine + shell processes"]
```

- **Daemon:** owns your session list, worktrees, and issue store. Starts automatically and stays up while any GUI, live tab, routine, or chat connector needs it.
- **PTY host:** owns running engine and shell processes. Survives both TUI exits and daemon restarts.
- **TUI / Web / Mobile:** viewports only. Closing them kills nothing.

See [Sessions](SESSIONS.md) for persistence and reboot rules.

## Where things live on disk

| What | Where |
|---|---|
| Session index | `~/.rove/tasks.json` |
| Worktrees | `~/.rove/worktrees/<repo-key>/<task-slug>/` |
| Folders of sessions started without one | `~/.rove/sessions/<date>-<random>/` |
| Issue store | `~/.rove/issues.json` |
| Daemon socket and log | `~/.rove/daemon.sock`, `~/.rove/daemon.log` |
| Settings | `~/.config/rove/state.json` (`rove config`) |
| Conversation history | Engine-owned, e.g. `~/.claude/projects/**` |

Set `ROVE_HOME_DIR` to move `~/.rove` data and runtime sockets without touching settings or engine transcripts.
