# Two Rove versions on one computer

One computer runs one daemon, and the newest Rove you open runs it. This matters after an update, or when the npm package and Rove Desktop are on different versions. Sessions keep running through every switch below.

![Two installs of Rove on one computer: opening a window from the newer one moves the daemon to it while three sessions keep running, and the older window follows](assets/reference/daemon-versions.svg)

## What happens when you open a window

A window is `rove`, `rove --web` or Rove Desktop.

| The window is | What happens |
|---|---|
| Newer than the daemon | The daemon restarts on the window's version |
| Older than the daemon | The window runs the daemon's version instead |
| An open terminal, now older | It shows **OLDER WINDOW**; `ctrl+a` `r` moves it over |
| An open `rove --web`, now older | It starts again at the same address |

The daemon waits to restart while a request or a routine start is in flight, or a session is working through Rove's provider gateway or [MCP server](MCP.md). An open `rove --web` waits until nobody has typed, talked or sent anything for ten seconds.

With no daemon running, any `rove` starts the newest one it knows: its own, or the one that ran the daemon last.

## What never moves the daemon

`rove api …`, hooks, `npx @sma1lboy/rove`, a source checkout, and a `rove` started inside a session.

`rove update`, `rove daemon …`, `rove api …` and `rove --version` always run the Rove you typed.

## Go back to an older version

```bash
rove update 0.9.360
```

This installs that version and moves the daemon to it. If the older Rove is already installed, run `rove daemon restart --force` from it. A newer window you open later takes the daemon back.

`rove daemon stop` is always obeyed. The next Rove that needs a daemon starts the newest one.

## Turn it off

| Variable | Effect |
|---|---|
| `ROVE_NO_FOLLOW=1` | An older window keeps its own version |
| `ROVE_NO_LEAD=1` | A window does not take the daemon over |

## When something goes wrong

- **The new version does not start.** Rove starts the previous one again, the window says so, and that version is not tried again. If npm already overwrote the previous version's folder, there is nothing to go back to.
- **The Rove behind the daemon was uninstalled.** After a minute, the next window you open moves the daemon to the newest Rove left. It says so if that one is older.
- **`refused to stop; not starting another`.** You ran `rove daemon restart` from a Rove older than the daemon, and the daemon kept running. A CLI before 0.9.351 prints `restarted` here although nothing changed.
- **`rove daemon restart` started another version.** When the daemon runs from a newer install, a plain restart starts again from that install, and the command says so. An install counts by what is in its folder now, so after npm puts an older version there, a restart starts that version.

## See also

- [daemon, doctor and reset](CLI-DAEMON.md)
- [Install and update](CLI.md#install-and-update)
- [Daemon troubleshooting](TROUBLESHOOTING-DAEMON.md)
