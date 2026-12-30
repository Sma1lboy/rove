# Logs and environment

Find desktop logs, export a diagnostics bundle for bug reports, or override how Rove Desktop locates the Rove CLI and bridge.

## Logs and diagnostics

- **Help › Show log file** opens `desktop.log` (`~/Library/Logs/Rove/` on macOS; the app user-data folder on Linux and Windows; rolls at 5 MB). It logs startup, bridge lifecycle, helper crashes, per-minute memory usage, and on macOS a `gpu-detail` breakdown (`footprint -p`, including dirty, peak, and purgeable `recl` totals) when GPU memory exceeds 512 MB (or when `ROVE_DESKTOP_DEBUG=1`), and never logs pairing tokens.
- **Help › Export diagnostics…** saves a single file with app/OS/GPU versions, per-process memory metrics, macOS GPU footprint categories, active terminal/canvas counts, renderer errors, and `desktop.log` for bug reports.

## Finding Rove and environment variables

On launch, the app searches for `rove` in this order: the path set in **Rove › Set Rove program…**, `ROVE_DESKTOP_BIN`, `PATH`, common install directories (Homebrew, `~/.bun/bin`, `~/.local/bin`, `~/.npm-global/bin`, nvm, Volta, asdf; `%APPDATA%\npm` and `~/.bun/bin` on Windows), and `${SHELL:-/bin/zsh} -lc 'command -v rove'` on macOS and Linux.

| Variable | Effect |
|---|---|
| `ROVE_DESKTOP_BIN` | Override the `rove` binary path |
| `ROVE_DESKTOP_URL` | Load an existing bridge URL instead of starting one |
| `ROVE_DESKTOP_SMOKE` | Render to a PNG path, print summary, and quit |
| `ROVE_DESKTOP_INSTALL_CMD` | Override the first-launch installer command |
| `ROVE_DESKTOP_BROWSER_SOCKET_PATH` | Override the local browser IPC socket path |
| `ROVE_DESKTOP_DEBUG` | Set to `1` to log renderer console messages and periodic macOS `gpu-detail` breakdowns |
| `ROVE_DESKTOP_NO_DISCLAIM` | Set to `1` on macOS to disable TCC responsibility disclaiming (`rove-disclaim`) for spawned subprocesses. The daemon and sessions are not affected: launchd starts them |

Example connecting to an existing bridge:

```sh
ROVE_DESKTOP_URL=http://127.0.0.1:7890/#token=… bun run start
```
