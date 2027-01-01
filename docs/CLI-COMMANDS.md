# Command details

Flags and usage for every top-level `rove` subcommand beyond `rove api` and daemon management.

## Managing workspaces

```bash
rove add [path]                                            # save repo (default .) and import linked worktrees
rove remove [path]                                         # forget saved repo (files and worktrees stay)
rove remove <ssh://…> --purge-credentials                  # also delete stored SSH password (macOS)
rove adopt [glob] [--repo <path>] [--vendor <engine>] [--yes]   # import existing worktrees as sessions
```

`--purge-credentials` accepts `true`/`1`/`yes` or `false`/`0`/`no`. `rove adopt` previews matches unless `--yes` (`-y`) is passed.

**Remote workspaces (experimental):** enable **Settings → Dev → Experimental** first:

```bash
rove add --remote --host <host> --user <user> --path <basePath> [--port N] [--key [path] | --password]
```

Password auth is macOS-only (stored in Keychain); Linux and Windows require `--key` or `ssh-agent`. Remote workspaces do not yet wrap engine execution over SSH; do not treat them as a remote execution boundary.

## completions

```bash
rove completions zsh --install          # source pre-generated file in ~/.zshrc
rove completions bash --install         # source in ~/.bashrc
rove completions fish --install         # install to ~/.config/fish/completions/rove.fish
rove completions zsh --path             # print pre-generated file path
source <(rove completions zsh)          # generate dynamically
```

Completes top-level commands and subcommand verbs (`api`, `bot`, `daemon`, `gateway`, `mcp`, `machine`, `mod`, `repo`, `skill`, `theme`, `weixin`, `lark`, `inbox`). Re-run after upgrading Rove to pick up new verbs.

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

Manage the opt-in loopback provider gateway ([Provider gateway](./CONFIGURATION-REFERENCE.md#provider-gateway)):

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

## mcp

Opt-in MCP server that exposes `rove api` to external clients without shell access ([MCP server](./MCP.md)):

```bash
rove mcp                                                       # run stdio MCP server (full mode)
rove mcp serve [--mode readonly|standard|full] [--readonly] [--allow-destructive]
rove mcp status [--json]
rove mcp enable [--port 7879] [--host 127.0.0.1] [--mode readonly|standard|full]
rove mcp disable
rove mcp token [--rotate] [--json]
rove mcp config [--client claude-desktop|cursor|codex|claude-code|generic] [--transport stdio|http] [--mode readonly|standard|full] [--show-token]
rove mcp tools [--mode readonly|standard|full] [--json]
```

Disabled by default. Distinct from `rove machine mcp`, which forwards remote machines' MCP servers locally.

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

## mod

```text
rove mod install <owner/repo[/subdir]> [--yes] [--ref <rev>]
rove mod install kanban | issues | magpie   install a first-party mod
rove mod link <dir>                         register a local directory (dev)
rove mod list                               first-party mods, installed + linked mods
rove mod search [query]                     browse the marketplace
rove mod outdated                           check installs against upstream
rove mod update <id…> | --all [--yes]       reinstall stale mods
rove mod enable <id> | disable <id>         toggle without unregistering
rove mod unlink <id>                        unregister a linked mod
rove mod uninstall <id-or-spec>             unregister + remove the checkout
rove mod config-dir <id>                    print its config directory
rove mod log <id> [-n <count>]              tail its command log (default 20)
rove mod action list [--mod <id>]
rove mod action invoke <mod-id.action-id> [args…]
rove mod pane open <mod-id.pane-id> [--task <task-id>]
rove mod pane open --mod <id> --entrypoint <pane-id>
rove mod widget <mod-id.widget-id>          run an iPhone widget once and check its output
```

Changes apply to a running daemon with no restart. See [Mod authoring](./MOD-AUTHORING.md).

## machine

```bash
rove machine add <ssh-target> [--alias <name>] [--port <n>] [--identity <file>] [--yes]
rove machine add --code <XXXX-XXXX> [--alias <name>] [--server <url>]
rove machine pair [--server <url>]
rove machine pairs
rove machine revoke <id|name>
rove machine doctor [alias] [--yes]
rove machine update [alias]
rove machine remove <alias>
rove machine list
rove machine tunnel <alias> [--print|--install|--uninstall] [--remote-port 2222] [--local-port 22]
rove machine inbound [allow|deny <class>]
rove machine primary [<path>] [--clear]
rove machine mcp <alias> [<name> <url> | <name> --clear]
rove machine sandbox login <e2b|daytona>
rove machine sandbox github <allow|deny>
rove machine sandbox new <e2b|daytona> [--size small|medium|large]
rove machine sandbox list
rove machine sandbox close <alias>
rove machine sandbox-exec [-t] [--no-wake] [--provider e2b|daytona] <id> <command>
rove machine exec [-t] [--cwd <dir>] [--timeout <seconds>] <alias> <command>
```

Manage remote SSH machines, machines paired through the relay ([Pair through the relay](MACHINES-RELAY.md)) and shared E2B or Daytona cloud sandboxes ([Machines](MACHINES.md)).

## weixin

```bash
rove weixin login [--bot <id>]
rove weixin status
rove weixin allow <user-id>
rove weixin deny <user-id>
rove weixin logout
rove weixin send "text" [--file <path>] [--subject <text>] [--attach <path>]
rove weixin bot [<id> | off]
```

Talk to one of your bots from WeChat; `bot` picks which one answers ([WeChat](./WEIXIN.md)).

## lark

```bash
rove lark connect [--brand feishu|lark] [--bot <id>]
rove lark status
rove lark allow <open_id>
rove lark deny <open_id>
rove lark tone [text]
rove lark bot [<id> | off]
rove lark disconnect
```

Talk to one of your bots from Lark or Feishu DMs and groups; `bot` picks which one answers ([Lark](./LARK.md)).

## inbox

```bash
rove inbox token add --name <name> [--icon <icon> | --logo <file.png>] [--id <id>] [--agent | --to routine:<id> | --bot <id>|self] [--rate 2/s] [--burst 5] [--daily N] [--expires 30d] [--server URL] [--json]
rove inbox token list [--json]
rove inbox token bind <id|name>... --bot <id>|self
rove inbox token unbind <id|name>...
rove inbox token issue <id>
rove inbox token edit <id|name> [--name <name>] [--icon <icon>|default | --logo <file.png>]
rove inbox token revoke <id>
rove inbox token add --name <name> --webhook json|github
rove inbox token webhook <id|name> on [--github] | rotate | off [--json]
rove inbox rotate [--server URL]
rove inbox send <url> --pubkey <key> --token <token> [--kind notify|agent] [--text <text>] [--image <file>]...
```

Webhooks: events from personal assistants, CI and other apps, through an encrypted token or a webhook (GitHub signed or a private JSON link). `notify` messages from one token share one row under **Webhooks** until handed to an agent; `--agent` tokens can start sessions automatically; `--bot` tokens send every message into that bot's chat ([Send a channel to a bot](ROUTINES-INBOX-BOTS.md)).

## bot

```bash
rove bot create <name> [--prompt <text> | --soul-file <path>] [--hello <text>] [--id <id>] [--engine <engine>] [--model <model>] [--effort <level>] [--look <json>] [--no-hello] [--json]
rove bot install <url|path> [--id <id>] [--engine <engine>] [--no-hello] [--json]
rove bot list [--json]
rove bot show <id> [--json]
rove bot open <id> [--json]
rove bot set <id> --description <text> [--json]
rove bot set <id> [--model <model>] [--effort <level>] [--json]
rove bot pause <id>
rove bot resume <id>
rove bot due <id> [--json]                      # exits 3 when there is nothing to bring up now
```

Standing personal agents, each with a home under `~/.rove/bots/<id>/` and one pinned session ([Bots](./BOTS.md)). `install` takes a [bot package](BOTS-PACKAGES.md).

## feedback

```bash
rove feedback --title <text> (--body <text> | --body-file <path>) [--kind bug|idea|question]
```

Files a GitHub issue via `gh issue create` (defaults to `bug`, appends version/OS info, `--body-file -` reads stdin). Falls back to a prefilled browser link if `gh` is unavailable.

## Internal subcommands

- **`rove pty-host`:** Background process owning terminal PTYs across UI exits and daemon restarts.
- **`rove hook <verb>`:** Engine activity hook callback (always exits `0`). User-facing verbs: `rove hook cleanup` removes settings-managed Claude hooks after switching to the [Claude Code plugin](CONFIGURATION-INTEGRATIONS.md#claude-code-plugin); `rove hook cleanup --all` takes Rove's hooks and skill out of every engine ([what they are](CONFIGURATION-INTEGRATIONS.md#what-rove-adds-to-your-engines)); `rove hook setup` (deprecated) cleans up legacy worktree-sync hooks.
