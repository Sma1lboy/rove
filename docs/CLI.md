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

`rove web` accepts bridge flags (`--port`, `--preset`, `--rotate-token`, `--install`, `--start`, `--stop`, `--uninstall`); see [Web client](WEB.md#through-an-encrypted-relay). Unknown subcommands print usage and exit `2`.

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

## Managing projects

```bash
rove add [path]                                            # save repo (default .) and import linked worktrees
rove remove [path]                                         # forget saved repo (files and worktrees stay)
rove remove <ssh://…> --purge-credentials                  # also delete stored SSH password (macOS)
rove adopt [glob] [--repo <path>] [--vendor <engine>] [--yes]   # import existing worktrees as sessions
```

`--purge-credentials` accepts `true`/`1`/`yes` or `false`/`0`/`no`. `rove adopt` previews matches unless `--yes` (`-y`) is passed.

**Remote projects (experimental):** enable **Settings → Dev → Experimental** first:

```bash
rove add --remote --host <host> --user <user> --path <basePath> [--port N] [--key [path] | --password]
```

Password auth is macOS-only (stored in Keychain); Linux and Windows require `--key` or `ssh-agent`. Remote projects do not yet wrap engine execution over SSH; do not treat them as a remote execution boundary.

## completions

```bash
rove completions zsh --install          # source pre-generated file in ~/.zshrc
rove completions bash --install         # source in ~/.bashrc
rove completions fish --install         # install to ~/.config/fish/completions/rove.fish
rove completions zsh --path             # print pre-generated file path
source <(rove completions zsh)          # generate dynamically
```

Completes top-level commands and subcommand verbs (`api`, `daemon`, `gateway`, `machine`, `plugin`, `repo`, `skill`, `theme`, `weixin`, `lark`, `inbox`). Re-run after upgrading Rove to pick up new verbs.

## export

```bash
rove export [--json | --csv | --format <json|csv|table>]
```

Read-only session list that works with the daemon stopped. Columns: `id, title, status, vendor, branch, repo, worktreePath`. Defaults to JSON.

## config

```bash
rove config [--path]     # alias: rove config path
```

Opens `~/.config/rove/state.json` in your editor ([Configuration](./CONFIGURATION.md)).

## gateway

Manage the opt-in loopback provider gateway ([Provider gateway](./CONFIGURATION.md#provider-gateway)):

```bash
rove gateway status [--json]
rove gateway enable [--port N] [--host 127.0.0.1] [--inject headless|off]
rove gateway disable
rove gateway list
rove gateway add <id> --protocol anthropic|openai --base-url <url> --models <csv> \
  [--priority N] [--api-key-env VAR] [--model-map from=to,...]
rove gateway remove <id> [--purge-key]
rove gateway set-key <id> [--stdin]
rove gateway delete-key <id>
rove gateway reset-cooldown [id]
```

`set-key` stores the key in macOS Keychain via hidden prompt or `--stdin`. On Linux and Windows it prints the environment variable to export for the daemon.

## theme

```bash
rove theme list                                  # alias: ls
rove theme add <url|path> [--name|-n <name>] [--force|-f] [--use]
rove theme import [ghostty|kitty|alacritty|wezterm] [--list] [--name|-n <name>] [--force|-f] [--no-use]
rove theme use <name>                            # switch to bundled or installed theme
rove theme remove <name>                         # alias: rm
```

User themes live in `~/.rove/themes/`. `add` accepts theme JSON, terminal color schemes, package directories, or package bundles. `add --use`, `import`, and `use` redraw running TUI and web windows immediately without a reload ([Themes](./themes.md)).

## repo

```bash
rove repo show [path]
rove repo set [path] [--init-script <text> | --init-script-file <path>] \
                     [--init-prompt <text> | --init-prompt-file <path>]
rove repo unset [path] [--init-script] [--init-prompt]
```

Sets per-user init overrides for a repository (default `.`). Committed `.rove/init.sh` and `.rove/init-prompt.md` files take precedence.

## skill

```bash
rove skill install [--agent ENGINE]…
rove skill status
rove skill print                                 # alias: rove --skill
```

Installs the bundled Rove `SKILL.md` into detected engine skill directories (repeat `--agent` to filter). Installed copies auto-refresh after upgrades. Claude is skipped when the Claude Code plugin is enabled.

## plugin

```text
rove plugin install <owner/repo[/subdir]> [--yes] [--ref <rev>]
rove plugin install kanban | issues            install a first-party mod
rove plugin link <dir>                         register a local directory (dev)
rove plugin list                               first-party mods, installed + linked plugins
rove plugin search [query]                     browse the marketplace
rove plugin outdated                           check installs against upstream
rove plugin update <id…> | --all [--yes]       reinstall stale plugins
rove plugin enable <id> | disable <id>         toggle without unregistering
rove plugin unlink <id>                        unregister a linked plugin
rove plugin uninstall <id-or-spec>             unregister + remove the checkout
rove plugin config-dir <id>                    print its config directory
rove plugin log <id> [-n <count>]              tail its command log (default 20)
rove plugin action list [--plugin <id>]
rove plugin action invoke <plugin-id.action-id> [args…]
rove plugin pane open <plugin-id.pane-id> [--task <task-id>]
rove plugin pane open --plugin <id> --entrypoint <pane-id>
```

Changes apply to a running daemon with no restart. See [Plugin authoring](./PLUGIN-AUTHORING.md).

## doctor

```bash
rove doctor [--report] [--fix] [--kill-orphans]
```

Checks install integrity, Bun version, terminal kitty-protocol support, git, engine CLIs/logins/hooks, daemon, PTY host, orphan processes, agent skill, and state files.

- `--report`: saves a diagnostic bundle (diagnosis, logs, env) for bug reports.
- `--fix`: prompts `y/N` for each safe remedy (never runs destructive steps automatically or without a TTY).
- `--kill-orphans`: sends SIGTERM then SIGKILL to orphan process groups listed by `doctor`. Review the plain report first.

See [Troubleshooting](./TROUBLESHOOTING.md).

## reset

```bash
rove reset [--hard] [--yes]
```

**Stops the daemon and PTY host, ending all running sessions.** Git worktrees are never deleted.

- `--hard` **permanently deletes** `~/.rove/tasks.json` and `~/.config/rove/state.json` (saved workspaces, custom engines, theme, and preferences).
- Without a TTY, `--yes` (`-y`) is required or `reset` prints the plan and exits `2`.

## daemon

```bash
rove daemon status                         # status JSON; exit 1 if stopped
rove daemon start [--resident]             # run in foreground
rove daemon stop
rove daemon restart                        # stop and respawn in background
rove daemon relay [--pty] [--preamble]     # bridge stdio to daemon/PTY socket
```

Bare `rove daemon` runs `status`. Logs write to `~/.rove/daemon.log`.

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

Re-run `autostart on` if you move the Rove install. Sessions still reopen on demand rather than at login ([Sessions](SESSIONS.md#what-survives)).

## machine

```bash
rove machine add <ssh-target> [--alias <name>] [--port <n>] [--identity <file>] [--yes]
rove machine doctor [alias] [--yes]
rove machine update [alias]
rove machine remove <alias>
rove machine list
rove machine tunnel <alias> [--print|--install|--uninstall] [--remote-port 2222] [--local-port 22]
rove machine inbound [allow|deny <class>]
rove machine primary [<path>] [--clear]
rove machine mcp <alias> [<name> <url> | <name> --clear]
rove machine sandbox login e2b
rove machine sandbox github <allow|deny>
rove machine sandbox new e2b
rove machine sandbox list
rove machine sandbox close <alias>
rove machine sandbox-exec [-t] <id> <command>
```

Manage remote SSH machines and shared E2B cloud sandboxes ([Machines](MACHINES.md)).

## weixin

```bash
rove weixin login
rove weixin status
rove weixin allow <user-id>
rove weixin deny <user-id>
rove weixin logout
rove weixin send "text" [--file <path>] [--subject <text>] [--attach <path>]
rove weixin agent [<task-id>]
```

Control Rove and receive notifications from WeChat ([WeChat](./WEIXIN.md)).

## lark

```bash
rove lark connect [--brand feishu|lark]
rove lark status
rove lark allow <open_id>
rove lark deny <open_id>
rove lark tone [text]
rove lark disconnect
```

Talk to your Rove agent from Lark or Feishu DMs and groups ([Lark](./LARK.md)).

## inbox

```bash
rove inbox token add --name <name> [--id <id>] [--agent] [--to routine:<id>] [--rate 2/s] [--burst 5] [--daily N] [--expires 30d] [--server URL] [--json]
rove inbox token list [--json]
rove inbox token revoke <id>
rove inbox rotate [--server URL]
rove inbox send <url> --pubkey <key> --token <token> [--kind notify|agent] [--text <text>] [--image <file>]...
```

Encrypted relay inbox for external agents. `notify` messages from one token share one row under **External messages** until handed to an agent; `--agent` tokens can start sessions automatically ([Routines → the inbox](ROUTINES.md#let-an-outside-agent-post-to-it-the-inbox)).

## feedback

```bash
rove feedback --title <text> (--body <text> | --body-file <path>) [--kind bug|idea|question]
```

Files a GitHub issue via `gh issue create` (defaults to `bug`, appends version/OS info, `--body-file -` reads stdin). Falls back to a prefilled browser link if `gh` is unavailable.

## Internal subcommands

- **`rove pty-host`:** Background process owning terminal PTYs across UI exits and daemon restarts.
- **`rove hook <verb>`:** Engine activity hook callback (always exits `0`). User-facing verbs: `rove hook cleanup` removes settings-managed Claude hooks after switching to the [Claude Code plugin](CONFIGURATION.md#claude-code-plugin); `rove hook setup` (deprecated) cleans up legacy worktree-sync hooks.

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
