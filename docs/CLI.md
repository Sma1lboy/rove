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
rove update 0.7.90     # pin a specific version
rove update --next     # switch to main merges (aliases: next, --channel next)
rove update --nightly  # switch to daily previews (aliases: nightly, --channel nightly)
rove update --stable   # switch back to stable (aliases: latest, stable)
rove update list       # list recent versions (alias: --list)
rove update dry-run    # print update command without running (alias: --dry-run)
```

Channels: `latest` (stable releases), `nightly` (daily full-suite builds), and `next` (every `main` merge). The chosen channel saves to `update.channel` in `state.json`. On Windows, `rove update` requires Git for Windows' bash.

**Updating files does not restart running processes.** Run `rove daemon restart` to reload the daemon (live sessions survive). Replacing the PTY host requires `rove reset`, which ends all live sessions. Run `rove doctor` to see which process is stale.

## Launching

```bash
rove            # launch TUI (first run opens setup wizard)
rove .          # open a directory as a standalone session
rove web        # serve web client on 127.0.0.1 (alias: rove --web)
```

`rove web` accepts bridge flags (`--port`, `--preset`, `--rotate-token`, `--install`, `--start`, `--stop`, `--uninstall`); see [Web client](WEB-SECURITY.md#through-an-encrypted-relay). Unknown subcommands print usage and exit `2`.

## Mirroring a worktree to the main repo (Spotlight)

```bash
rove api spotlight --task-id ID            # mirror worktree live into main repo (alias: --on)
rove api spotlight --status [--repo PATH]  # check active spotlight(s)
rove api spotlight --off [--repo PATH | --task-id ID]  # stop and restore main repo
```

Spotlight mirrors a local managed single-repo task's worktree into the main repository checkout without changing branches or `HEAD`, so fixed-path tools (Xcode, Android Studio, local servers) run the task's latest files. Requires a clean main repo and restores it losslessly on `--off`, task deletion, or daemon exit. See [Managing worktrees](WORKTREES.md#spotlight-main-repo-mirror).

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
  machine <verb>          Other computers running Rove (add|doctor|update|remove|…)
  weixin <verb>           Talk to Rove from WeChat (login|logout|status|allow|deny|send|agent)
  lark <verb>             Talk to Rove from Lark (connect|disconnect|status|allow|deny|tone)
  inbox <verb>            Encrypted inbox outside agents post to (token|rotate|send)
  doctor [--report|--fix] Diagnose daemon/PTY/engines/git; --fix walks the remedies
  config [--path]         Open rove's config file (state.json) in your editor
  reset [--hard]          Stop runtimes; optionally wipe task/UI state
  theme <verb>            Manage user themes (list|add|import|use|remove)
  skill <verb>            Install the rove agent skill (install|status|print)
  plugin <verb>           Install and run plugins (install|link|list|search|…)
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

## Exit codes

- **0:** Success (including no-op state checks like `daemon stop` when stopped).
- **1:** Runtime failure.
- **2:** Invalid command, verb, or flag (prints usage).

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

## Where state lives

Data lives under `~/.rove/` (or `$ROVE_HOME_DIR`): `tasks.json`, `worktrees/<repo-key>/<task-slug>/`, `weixin/`, `themes/`, `settings/keybindings.yaml`, issues, notes, routines, sockets, pidfiles, logs, and plugin data. Preferences live in `~/.config/rove/state.json`.

## In this section

- [Command details](CLI-COMMANDS.md)
- [daemon, doctor and reset](CLI-DAEMON.md)
