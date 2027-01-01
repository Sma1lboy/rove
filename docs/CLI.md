# CLI reference

Complete reference for the `rove` binary. For the scriptable JSON surface, see [`rove api`](./API.md). Run `rove --help` or `rove api schema` when in doubt.

## Install and update

Requires git, Bun ≥ 1.3.11 (installed automatically if missing), and at least one engine CLI on `PATH`:

```bash
curl -fsSL https://rove.run/install.sh | sh   # installs Bun, then Rove
npm install -g @sma1lboy/rove                 # npm (prompts for Bun if needed)
bun install -g @sma1lboy/rove                 # bun
npx @sma1lboy/rove                            # run without installing
```

Set `ROVE_BUN` to pick a Bun binary, `ROVE_NO_BUN_BOOTSTRAP=1` to skip the Bun install prompt, or `ROVE_SKIP_BUN_CHECK=1` to bypass the version floor.

```bash
rove update            # newest build on your current channel
rove update 0.7.90     # install exactly this version, also an older one
rove update --next     # switch to main merges (aliases: next, --channel next)
rove update --nightly  # switch to daily previews (aliases: nightly, --channel nightly)
rove update --stable   # switch back to stable (aliases: latest, stable)
rove update list       # list recent versions (alias: --list)
rove update dry-run    # print update command without running (alias: --dry-run)
```

Channels: `latest` (stable releases), `nightly` (daily full-suite builds), and `next` (every `main` merge). The chosen channel saves to `update.channel` in `state.json`. On Windows, `rove update` requires Git for Windows' bash.

**Updating to a channel does not restart running processes.** An exact version does move a running daemon to it, also down a version; live sessions survive. After a channel update, run `rove daemon restart` to reload the daemon (live sessions survive). Run `rove pty-host handoff` to move live sessions to a new PTY host; if it refuses, nothing changes, and only `rove reset` replaces the host, which ends all live sessions. Run `rove doctor` to see which process is stale.

If the socket still accepts connections but Rove cannot verify its owner, restart waits for the old listener to close rather than launching a competing daemon. On Windows this can happen when a daemon started over SSH or from an elevated terminal. Run `rove daemon restart` in the original account and privilege level. `rove daemon status --json` reports `unresponsive: true` instead of a stale PID in this case.

## Launching

```bash
rove            # launch TUI (first run opens setup wizard)
rove .          # open a directory as a standalone session
rove web        # serve web client on 127.0.0.1 (alias: rove --web)
```

`rove web` accepts bridge flags (`--port`, `--preset`, `--rotate-token`, `--install`, `--start`, `--stop`, `--uninstall`); see [Web client](WEB-SECURITY.md#through-an-encrypted-relay). Unknown subcommands print usage and exit `2`.

## Moving a session to another machine

```bash
rove api session-move --task-id ID --to narwhal --dry-run   # check, and show what would move
rove api session-move --task-id ID --to narwhal             # copy it there; the source stays
rove api session-move --task-id ID --to local --delete-source
```

Moves a stopped single-repo session, with its commits, uncommitted files and engine transcript, between this machine and a registered one. See [Machines](MACHINES.md#move-a-session-to-another-machine).

## All commands

```text
rove <version>

Usage: rove [command] [options]

Run with no command to launch PureTUI.
Run `rove .` (or `rove <path>`) to open a directory as a standalone task.

Commands:
  completions <shell>     Generate shell completion script (bash/zsh/fish)
  add [path]              Save a repo path for the new-task picker
  remove [path]           Forget a saved project (inverse of add; non-destructive)
  adopt [glob]            Import existing git worktrees as tasks
  export [--csv|--json]   Print the task list (json/csv/table; daemon-free)
  repo <verb>             Per-repo init script + first prompt (show|set|unset)
  api <verb>              Scriptable RPC surface for agents (see `rove api --help`)
  daemon <verb>           Manage the daemon (status|start|stop|restart|relay|autostart)
  gateway <verb>          Optional local loopback provider gateway (status|enable|disable|list|…)
  mcp <verb>              Opt-in MCP server for external clients (serve|status|enable|disable|token|config|tools)
  machine <verb>          Other computers running Rove (add|doctor|update|remove|…)
  weixin <verb>           Talk to Rove from WeChat (login|logout|status|allow|deny|send|bot)
  lark <verb>             Talk to Rove from Lark (connect|disconnect|status|allow|deny|tone|bot)
  inbox <verb>            Webhooks: events from assistants and other apps (token|rotate|send)
  bot <verb>              Standing personal agents (create|install|list|show|…)
  doctor [--report|--fix] Diagnose daemon/PTY/engines/git; --fix walks the remedies
  config [--path]         Open rove's config file (state.json) in your editor
  reset [--hard]          Stop runtimes; optionally wipe task/UI state
  theme <verb>            Manage user themes (list|add|import|use|remove)
  skill <verb>            Install the rove agent skill (install|status|print)
  mod <verb>              Install and run mods (install|link|list|search|…)
  web [bridge flags]      Serve the browser client on 127.0.0.1 and print its link
  feedback                File a GitHub issue on the Rove repo
  update [version|channel|list]   Self-update rove, switch channel, or list versions

Options:
  -v, --version           Print version
  -h, --help              Print this help
  --skill                 Print the agent skill file and exit
  --web [bridge flags]    Alias for `web`
```

`rove version` and `rove help` work as aliases for `-v` and `-h`.

`--help` or `-h` after any command or verb (`rove machine update --help`) prints its usage and exits 0. It starts nothing, does not contact the daemon and changes nothing in `~/.rove`. Commands that pass arguments on only look at their own: `rove machine exec deck 'ls --help'` runs `ls --help` on `deck`.

## Exit codes

- **0:** Success (including no-op state checks like `daemon stop` when stopped).
- **1:** Runtime failure.
- **2:** Invalid command, verb, or flag (prints usage). Also `rove` and `rove <path>` without a terminal for input and output: they print one line and open nothing.

## Environment variables

Only `ROVE_*` variables are read:

| Variable | Effect |
|---|---|
| `ROVE_HOME_DIR` | Base directory for `~/.rove` runtime and session data |
| `ROVE_OPEN_EDITOR` | GUI editor command for opening workspaces |
| `ROVE_DEV=1` | Developer checkout mode (hides update chip) |
| `ROVE_DEBUG=1` | Print full startup errors |
| `ROVE_WEIXIN_BASE_URL` | Override WeChat iLink endpoint (testing) |
| `ROVE_TASK_ID` / `ROVE_TAB_ID` | Calling session/tab inside Rove-hosted terminals |
| `ROVE_FILETREE_WATCH=0` | Disable live file tree watching (`r` refreshes) |
| `ROVE_RPC_TIMEOUT_MS` | Daemon RPC timeout in ms (default `20000`, `<=0` waits) |
| `ROVE_CONNECT_TIMEOUT_MS` | Socket connect timeout in ms (default `5000`, `<=0` waits) |
| `ROVE_DAEMON_IDLE_GRACE_MS` | Idle grace before daemon stops (default `3000`) |
| `ROVE_HOOK_DEBUG=1` | Print engine-hook errors to stderr |
| `ROVE_TMUX_SHIM=1` / `0` | Turn the [tmux shim](#tmux-shim) on or off for engines launched from this environment; outranks `terminal.tmuxShim` |

## `rove` inside engine sessions

On macOS and Linux, an engine session started by an installed Rove gets `~/.rove/bin/<install>` at the front of `PATH`, where `<install>` is a short hash of the install that started the session. The `rove` there is a small `sh` script that runs that install's `rove-run.js` on Bun directly, skipping the Node launcher npm installs (about 28 ms less CPU per call). Each install has its own script, so starting a session from a second Rove on the machine (a source checkout, another version) does not change which `rove` a running session gets. If the recorded Bun or `rove-run.js` is gone, the script drops its directory from `PATH` and runs the `rove` found there, so output stays the same. When the daemon starts it points the scripts of every install at its own, so a session that was open during an update runs the new version's commands. A source checkout gets a script that runs its own `src/cli/rove.ts`. Windows gets no script. Sessions started by a Rove from before this layout have the shared `~/.rove/bin` on `PATH` instead. The daemon keeps the `rove` there pointed at its own install and puts it back when an older install rewrites it, so those sessions send with the daemon's version.

## tmux shim

Some tools open panes by calling `tmux` when `$TMUX` is set, for example agent teams that run each teammate in its own pane. Set `terminal.tmuxShim` to `true` (or `ROVE_TMUX_SHIM=1`) and engine sessions started afterwards get a `tmux` command that opens those panes as Rove split panes instead, so you don't need a real tmux inside Rove.

The engine's shell gets `~/.rove/tmux-shim` at the front of `PATH`, plus a `TMUX` and `TMUX_PANE` that point at the session. Pane ids are `%<tab×1000+pane>` (tab-2's second pane is `%2002`); window ids are `@<tab>`.

| Command | What Rove does |
|---|---|
| `-V`, `display-message -p` | Prints the version, or expands `#{pane_id}`, `#{window_id}`, `#{session_name}`, `#{pane_index}`, `#{window_index}` |
| `split-window [-h\|-v] [-t pane] [-c dir] [-P -F fmt] [cmd]` | Splits the pane right (`-h`) or down, then types `cmd` into the new shell |
| `new-window [-c dir] [-P -F fmt] [cmd]` | Opens a new shell tab in the session |
| `send-keys [-t pane] [-l] keys…` | Writes text and key names (`Enter`, `C-c`, `Escape`, `M-x`, arrows) to the pane |
| `list-panes [-a\|-s] [-F fmt]` | Lists panes of the window, or of every tab |
| `kill-pane -t pane` | Closes the pane (a lone pane closes its tab); the engine's own pane is refused |
| `select-pane`, `has-session`, layout and option commands | Succeed and do nothing |

Any other command goes to the real `tmux` with `TMUX` cleared, or fails with a message when none is installed. Outside a Rove session (no `ROVE_TASK_ID`, or a real tmux's `$TMUX`), every call goes straight to the real `tmux`. A command given to `split-window` runs in a shell, so its pane stays open after the command ends.

## Where state lives

Data lives under `~/.rove/` (or `$ROVE_HOME_DIR`): `tasks.json`, `worktrees/<repo-key>/<task-slug>/`, `weixin/`, `themes/`, `settings/keybindings.yaml`, issues, notes, routines, sockets, pidfiles, logs, and mod data. Preferences live in `~/.config/rove/state.json`.

## In this section

- [Command details](CLI-COMMANDS.md)
- [daemon, doctor and reset](CLI-DAEMON.md)
