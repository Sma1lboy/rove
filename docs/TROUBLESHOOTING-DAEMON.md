# Daemon and processes

Diagnose wedged daemons, leaked orphan processes, home-path mismatches, and duplicate installations.

## The daemon, sidebar, or a terminal session looks wedged

Run read-only diagnostics first:

```bash
rove doctor
rove api inspect --task-id <task-id> --pretty
rove doctor --report    # writes ~/.rove/rove-doctor-report.txt
```

Check raw logs under `~/.rove/`:

| File | Contents |
|---|---|
| `~/.rove/daemon.log` | Daemon startup, RPC errors, deletion audit |
| `~/.rove/pty.log` | PTY host startup and session failures |
| `~/.rove/client.log` | Client reconnects and `[pane-crash]` render errors |

If the daemon process is alive but stops answering, Rove does not replace it on its own: the TUI shows **DAEMON NOT ANSWERING** and keeps retrying, and `rove` commands fail with the daemon's pid. Run `rove daemon restart`.

After upgrading, the next window you open moves the daemon to the new version; `rove daemon restart` does it at once. An **OLDER WINDOW** banner means this window is older than the daemon: restart the window. Replace a stale PTY host with `rove pty-host handoff`, which keeps live sessions running. If it refuses, or the host is wedged, use `rove reset` (**ends all live sessions**, keeps worktrees). `rove doctor --fix` walks safe fixes with per-fix confirmation and only prints destructive commands.

## Rove is spawning more processes than it should

Normal background polling runs `ps` every ~2 seconds (`engine.foregroundWalk`) and `git status` only when disconnected from the daemon. To profile unexpected spawns:

```bash
ROVE_SPAWN_PROFILE=/tmp/rove-spawns.log rove
```

After 30 seconds, summarize by call site:

```bash
jq -r .site /tmp/rove-spawns.log | sort | uniq -c | sort -rn
```

Include the counts (and `cwd` fields if one repo dominates) in a bug report. When unset, `ROVE_SPAWN_PROFILE` has no overhead.

## Processes keep running days after their session is gone

If an engine or PTY host is killed externally (`kill -9`, OOM, crash), child processes (dev servers, test runners, browsers) can reparent to init and keep running.

Check for orphans with `rove doctor`, which lists the ones started from the current Rove home:

```bash
rove doctor
```

**Review the list before killing:** backgrounded dev servers or tunnels you started manually from a closed Rove tab look identical to leaked processes. Once verified, stop them with:

```bash
rove doctor --kill-orphans
```

On Linux with `hidepid=2` or restricted permissions, `rove doctor` reports `✗ could not read process environments` instead of pretending none exist.

## Rove says the daemon serves a different home

A client refuses a daemon serving a different state home (commonly caused by inherited `ROVE_HOME_DIR` or `ROVE_DAEMON_SOCKET_PATH` overrides from a sandbox shell).

Check and clear inherited overrides, then restart:

```bash
env | grep -E '^ROVE_(HOME_DIR|DAEMON_SOCKET_PATH)='
unset ROVE_DAEMON_SOCKET_PATH ROVE_HOME_DIR
rove daemon restart
```

`rove daemon stop` refuses to stop a daemon that serves a different home than yours, so a throwaway `ROVE_HOME_DIR` with an inherited `ROVE_DAEMON_SOCKET_PATH` can't stop your real daemon. A script that runs Rove in a throwaway home should unset `ROVE_DAEMON_SOCKET_PATH`, `ROVE_TASK_ID`, `ROVE_TAB_ID` and `ROVE_TERMINAL_PTY` first.

For an intentional second instance, export both `ROVE_HOME_DIR` and its full socket/pidfile overrides ([Runtime path overrides](CONFIGURATION.md#runtime-path-overrides)).

## Rove refuses to start a second daemon on one home

Only one daemon may serve a given state home. If `ROVE_DAEMON_SOCKET_PATH` points elsewhere while `ROVE_HOME_DIR` points to a home already served by a live daemon, Rove refuses to start to prevent split state.

Either stop the existing daemon or use a separate home:

```bash
rove daemon stop                       # from the existing daemon's environment
# or:
export ROVE_HOME_DIR=/path/to/other-home
```

## Two daemons, or engine tabs split across hosts, after an upgrade

An outdated global binary (`npm`, Homebrew, or Bun) can start a second daemon or PTY host beside your current install.

```bash
rove --version        # verify every PATH entry matches
rove doctor           # check CLI vs daemon versions
rove daemon restart
```

Remove or update any stale `rove` binary on your `PATH`.

## Memory stays high after upgrading from a pre-0.8 build

Pre-0.8 Rove used `tmux -L rove` sessions that survive upgrades. Check with `rove doctor` (look for `legacy tmux:`) and stop them cleanly:

```bash
rove reset
```

`rove reset` terminates legacy process groups cleanly without touching worktrees or the session index (add `--hard` only to wipe session and UI state).
