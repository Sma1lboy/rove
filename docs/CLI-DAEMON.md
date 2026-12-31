# daemon, doctor and reset

Control the background daemon, diagnose environment issues with `rove doctor`, or stop all runtimes with `rove reset`.

![TUI exits on ctrl+q while rove-daemon and rove pty-host keep running; rove daemon restart reloads only the daemon, and rove reset stops both daemon and PTY host](assets/reference/process-lifetimes.svg)

## daemon

```bash
rove daemon status                         # status JSON; exit 1 if stopped
rove daemon start [--resident]             # run in foreground
rove daemon stop                           # returns once the process is gone
rove daemon restart [--force]              # stop and respawn in background
rove daemon relay [--pty] [--preamble]     # bridge stdio to daemon/PTY socket
```

Bare `rove daemon` runs `status`. In its JSON, `invocation` is the command line of the Rove the daemon runs from, `dev` is `true` for a source checkout, and `busy` counts the requests and routine starts a restart would cut off. Logs write to `~/.rove/daemon.log`.

`stop` prints `stopped` only when the old process has exited, normally within a few seconds. A daemon that does not finish is killed (`stopped (pid N did not stop in time and was killed)`). It exits `1` if the daemon refused or its process is still running. Hosted sessions keep running. A precheck or script that was running is cut off and [recorded that way](./ROUTINES-REPORTS.md#run-outcomes-and-reports). `daemon.log` names any part of the daemon that did not finish in time (`[daemon-shutdown]`).

### Two versions on one computer

The newest Rove you open runs the daemon, and older windows follow it. Sessions keep running through the switch. See [Two Rove versions on one computer](CLI-DAEMON-VERSIONS.md).

### Headless hosts: `--resident`

By default, the daemon stops shortly after the last UI disconnects unless a session or routine holds it. Pass `--resident` on headless servers so the daemon never idle-stops. Residency persists across `rove daemon restart` until an explicit `rove daemon stop`.

### Start at login: `autostart`

```bash
rove daemon autostart on     # start resident daemon at login
rove daemon autostart off    # disable login start (keeps running daemon)
rove daemon autostart        # show current status
```

| System | Registration |
|---|---|
| Linux | `~/.config/systemd/user/rove.service` (`loginctl enable-linger $USER` for boot) |
| macOS | `~/Library/LaunchAgents/run.rove.daemon.plist` |
| Windows | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (`Rove`) |

When another Rove takes the daemon over, it points these entries, and the one from `rove --web --install`, at itself if the Rove they name is older or gone. Re-run `autostart on` if you move the Rove install. Sessions still reopen on demand rather than at login ([Sessions](SESSIONS.md#what-survives)).

## doctor

```bash
rove doctor [--report] [--fix] [--kill-orphans]
```

Checks install integrity, Bun version, terminal kitty-protocol support, git, engine CLIs/logins/hooks, daemon, PTY host, orphan processes, agent skill, and state files. Orphans that belong to another `ROVE_HOME_DIR` are left out. In a home Rove has never started in, the daemon, PTY host and agent skill are reported as not started or not installed yet, not as faults.

- `--report`: saves a diagnostic bundle (diagnosis, logs, env) for bug reports.
- `--fix`: prompts `y/N` for each safe remedy (never runs destructive steps automatically or without a TTY).
- `--kill-orphans`: sends SIGTERM then SIGKILL to orphan process groups listed by `doctor`. Review the plain report first.

See [Troubleshooting](./TROUBLESHOOTING.md).

## pty-host handoff

```bash
rove pty-host handoff
```

Replaces the running PTY host with a fresh one from the installed Rove (for example after an upgrade) **without ending any session**. Afterwards it checks each session on the new host and prints the new host's pid and the number still running; if any were lost, it names them and exits `1`. macOS and Linux only; on other platforms it exits `1` with `HANDOFF_UNSUPPORTED`. If the new host fails at any point before it is ready, the old one keeps running with every session and the command exits `1` with `HANDOFF_FAILED`. A host from 0.9.345 or earlier that was itself started by a handoff may be unable to pass every session on; the command then moves none of them, and only `rove reset` replaces that host. Details: [Sessions](./SESSIONS.md#live-handoff).

## reset

```bash
rove reset [--hard] [--yes]
```

**Stops the daemon and PTY host, ending all running sessions.** Git worktrees are never deleted.

- `--hard` **permanently deletes** `~/.rove/tasks.json` and `~/.config/rove/state.json` (saved workspaces, custom engines, theme, and preferences).
- Without a TTY, `--yes` (`-y`) is required or `reset` prints the plan and exits `2`.
