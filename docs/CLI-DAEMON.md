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

The newest Rove runs the daemon. When you open a window (`rove`, `rove --web`, Rove Desktop) that is newer than the running daemon, the daemon restarts on that version. Sessions keep running. It waits as long as a request or a routine start is in flight, or a session is working through Rove's provider gateway or [MCP server](MCP.md). `rove api …`, hooks, `npx @sma1lboy/rove`, a source checkout and a `rove` started inside a session never do this.

A window older than the daemon runs on the daemon's version instead of its own, so both are the same Rove. An open `rove --web`, also as a login service, does this when a newer version takes the daemon over: it starts again at the same address with its own options, once nobody has typed, talked or sent anything for ten seconds. An open terminal window keeps its version and shows **OLDER WINDOW**; `ctrl+a` `r` moves it over. `rove update`, `rove daemon …`, `rove api …` and `rove --version` always run the Rove you typed. `ROVE_NO_FOLLOW=1` turns this off.

When the new version does not start, the previous one is started again, the window says so, and that version is not tried again. When npm has already overwritten the previous version's folder, there is nothing to go back to.

When the Rove the daemon runs from has been uninstalled for a minute, the next window you open moves the daemon to the newest Rove that is left, and says so if that is an older one.

With no daemon running, any `rove` starts the newest one it knows: its own, or the one that ran the daemon last. That includes the login services below. `ROVE_NO_LEAD=1` keeps a window from taking the daemon over.

`rove daemon restart` never takes the daemon down a version by accident. When the daemon runs from another, newer install, it starts again from that install, and the command says so. A `rove` from before this rule cannot know it: the daemon refuses its restart and keeps running. Such a CLI says `refused to stop; not starting another`, or, before 0.9.351, `restarted` although nothing changed.

To go down on purpose, run [`rove update <version>`](CLI.md#install-and-update): it installs that version and moves the daemon to it, also when the daemon runs from another install. When the older Rove is already installed, `rove daemon restart --force` from it does the same. A newer window you open later takes the daemon back. `rove daemon stop` is always obeyed; the next Rove that needs a daemon starts the newest one.

An install counts by what is in its folder now. After npm puts an older version in the folder the daemon runs from, a plain `rove daemon restart` starts that version.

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
