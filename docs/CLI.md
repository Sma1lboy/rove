# CLI reference

Everything the `rove` binary does. The scriptable surface for agents and
scripts has its own page: [`rove api`](./API.md).

Two things stay authoritative if this page and the binary ever disagree:
`rove --help` for the command list, and `rove api schema` for the `rove api`
surface.

## Install and update

Needs git and at least one engine CLI on `PATH`. The CLI runs on the Bun
runtime (≥ 1.3.11); each route below installs Bun for you when it is missing.

```bash
curl -fsSL https://rove.run/install.sh | sh   # installs Bun, then Rove
npm install -g @sma1lboy/rove                         # npm (asks about Bun on first run)
bun install -g @sma1lboy/rove                         # bun
npx @sma1lboy/rove                                    # try without installing
```

The `rove` bin is a small launcher: it runs the CLI directly when
started by Bun, and find (or offer to install) a Bun when started by node,
which is what `npm install -g` and `npx` do. Two environment variables steer
that: `ROVE_BUN` names the Bun binary to use, `ROVE_NO_BUN_BOOTSTRAP=1` turns a
missing Bun into a plain error instead of an install offer. A Bun older than the
package's `engines.bun` floor (1.3.11) is refused with the upgrade command for
it, since Rove's terminals need Bun's PTY API and produce nothing at all
without it; `ROVE_SKIP_BUN_CHECK=1` overrides that at your own risk.

The installed package exposes only `rove`. Product data lives under `~/.rove`
and `~/.config/rove/state.json`.

```bash
rove update            # newest build on the channel you follow
rove update 0.7.90     # pin a version
rove update --next     # install the newest build of main and follow it (also: next, --channel next)
rove update --nightly  # install the nightly preview and follow it (also: nightly, --channel nightly)
rove update --stable   # go back to stable releases (also: latest, stable)
rove update list       # browse recent versions (also: --list)
rove update dry-run    # print the command without running it (also: --dry-run)
```

There are three channels. `latest` is the stable line — batched, reviewed
releases, cut by hand. `next` is published on every merge to `main` after the
fast checks (lint, typecheck, unit tests, build) only. `nightly` is an automated
daily cut from `main` behind the full suite. Neither `next` nor `nightly` has
been reviewed as a set, so expect rough edges in exchange for changes landing
days (nightly) or minutes (next) earlier.

The channel you pick is remembered in `~/.config/rove/state.json`
(`update.channel`), so a bare `rove update` and the update check keep following
it. `rove update --next` and friends remember it once their install succeeds;
Settings → General → Updates (and Settings → About on the web) sets it the
moment you pick stable / next / nightly, with a "notify me about new versions"
checkbox (`update.notify`) and a `[ check for updates ]` button that asks npm
about the chosen channel right away. Picking a channel installs nothing: run
`rove update`, or open the Update page the check offers. Until you pick, Rove
follows the channel of the build you are running. A pinned version never changes
the setting.

rove updates using whichever package manager owns the `rove` on your `PATH`,
so the new version can't land in a shadowed prefix. Manual fallback:
`npm install -g @sma1lboy/rove@latest` (or `@next`, `@nightly`).

The update script is POSIX shell. On Windows, Rove runs it through Git for
Windows' bash — the same shell every engine and terminal tab launches through
— so `rove update` needs Git for Windows installed, exactly like the rest of
the app. Without it the command says so and points at the manual fallback.

Some versions are marked breaking. Installing across one prints a heads-up
(`dry-run` included, so the rehearsal shows it too), and the next launch asks
you to run `rove reset` first. Worktrees are never touched.

**Installing new files does not replace running processes.** Rove keeps two of
them, and a finished `rove update` says so:

- The **daemon** holds the fast-moving code. `rove daemon restart` replaces it
  and never touches a live session.
- The **PTY host** owns every running engine and terminal. It survives a
  daemon restart *by design*, so only `rove reset` replaces it — at the cost
  of every live session. A long-lived host can end up serving code from
  several releases ago.

`rove doctor` reports both versions and tells you which one is actually stale.

## Launching

```bash
rove            # the TUI (first run: onboarding wizard)
rove .          # open a directory as a task, the `code .` gesture
rove web        # serve the browser client on 127.0.0.1 and print its link (alias: rove --web)
```

`rove web` (also spelled `rove --web`) takes the bridge's flags (`--port`, `--preset`, `--rotate-token`);
see [WEB.md](WEB.md). `rove --web --install` keeps it running as a login
service (launchd on macOS, systemd on Linux) so a paired phone reaches this
computer with no terminal open; `--stop` / `--start` stop and start it,
`--uninstall` removes it
([WEB.md](WEB.md#through-an-encrypted-relay)).

A typo never silently opens the TUI: an unknown subcommand prints usage and
exits 2.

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

Bare `rove version` and `rove help` work too, as spelled-out forms of the
flags.

## Managing projects

```bash
rove add [path]      # save a repo for the new-task picker (defaults to .)
rove remove [path]   # forget it; files, worktrees, and tasks all stay
rove remove <ssh://…> --purge-credentials
                     # also delete that remote project's SSH password from the
                     # OS keychain (macOS). Off by default — forgetting a
                     # project never destroys a stored secret on its own.
rove adopt [glob] [--repo <path>] [--vendor <engine>] [--yes]
                     # list/import existing git worktrees as tasks
```

`rove remove` accepts `--purge-credentials=true`, `--purge-credentials=1`,
and `--purge-credentials=yes` to purge the credential, just like the bare flag.
`--purge-credentials=false`, `--purge-credentials=0`, and
`--purge-credentials=no` preserve the credential while forgetting the project.
Any other inline value exits with status 2 and displays usage before forgetting
the project or deleting its credential.

`rove add` needs a real git repo. It creates the project's sidebar row and
folds in any existing unlinked worktrees as tasks.

Point it at a *linked* worktree and it saves the repository, not the worktree:
one repo is one project, whichever of its checkouts you name. The folded-in
worktrees never include the repository's own primary checkout — that is the
project, not a disposable task.

`rove adopt` scans the current repo by default; `--repo <path>` selects another
one and `--vendor <engine>` chooses the engine recorded on imported tasks. With
no glob it is a dry run that lists what it would import; pass a glob to filter
(`rove adopt 'feature-*'`) and `--yes` / `-y` to actually do it.

**Remote projects** (experimental; enable Settings → Dev → Experimental
first) can register an SSH host and create task worktrees there:

```bash
rove add --remote --host <host> --user <user> --path <basePath> \
         [--port N] [--key [path] | --password]
```

A remote project is identified by host, user, port **and** `--path`, so two
repositories on one host are two projects. A project registered before the
base path was part of that identity keeps its original `ssh://user@host` key.

Auth is either `--key` (ssh-agent when you omit the path) or `--password`.
Password auth is **macOS-only today**: Rove prompts for it and stores only a
reference in `state.json`; the secret lives in the macOS keychain. Linux and
Windows reject `--password`, so use a key or ssh-agent there.

This is not remote-execution parity yet. Remote worktree creation is wired,
but the current Hosted PTY engine launcher does not wrap the engine command in
SSH. A remote-only worktree path therefore cannot be treated like a supported
local engine cwd, and engine launch may fail. Files/diffs and repo init also
lack full remote parity. Do not use this experiment as a security boundary or
assume prompts, engine execution, or repository reads are confined to the SSH
host.

## completions

```bash
source <(rove completions zsh)          # generate now (a process per shell)
rove completions zsh --install          # hook the pre-generated file into ~/.zshrc
rove completions bash --install         # …into ~/.bashrc
rove completions fish --install         # ~/.config/fish/completions/rove.fish
rove completions zsh --path             # print the shipped script's path
```

The script is a build-time constant, so the package ships it:
`dist/completions/rove.<shell>`. `--path` prints that file's path and
`--install` writes `source "<path>"` into your shell config, which a new shell
reads with no process at all — unlike `source <(rove completions zsh)`, which
starts the CLI (node launcher → bun, ≈0.3s) on every new shell just to print
1.8KB of static text. The first-run wizard writes the file form; the
`source <(…)` form keeps working, and is the only one available in a source
checkout, where no `dist/completions` exists (`--path` then fails instead of
printing a path that is not there).

Completes two levels: the subcommand, then its verb.

```text
rove <TAB>          completions add remove adopt export repo api daemon …
rove daemon <TAB>   status start stop restart relay autostart
rove machine <TAB>  add doctor update remove list tunnel inbound primary mcp sandbox-exec
rove theme <TAB>    list add import use remove
rove api routine-<TAB>   routine-list routine-create routine-update …
```

`api`, `daemon`, `gateway`, `machine`, `plugin`, `repo`, `skill`, `theme`, `weixin`, `lark` and
`inbox` carry verbs;
the rest take flags only, and get no second level rather than an invented one.
Flags are never completed — each subcommand owns its own.

Both levels are derived, not transcribed. The `api` verbs come from the same
registry `rove api schema` enumerates, and the others from a table each
command validates its own argv against — so a verb the CLI accepts but the
completion script omits is not a state the two can reach. The verbs `rove
--help` names come from that same table. Regenerate the
script after upgrading Rove to pick up new verbs.

## export

```bash
rove export [--json | --csv | --format <json|csv|table>]   # --format=<fmt> works too
```

Prints your task list. Read-only and **works with the daemon down**, which is
what makes it different from `rove api list`. Columns: `id, title, status,
vendor, branch, repo, worktreePath`. Default is JSON; `--format
table` aligns it for humans.

## config

```bash
rove config [--path]     # `rove config path` works too
```

Opens `~/.config/rove/state.json` in your editor. See
[Configuration](./CONFIGURATION.md).

## gateway

Manage the opt-in local loopback provider gateway in `rove-daemon` (off by
default; see [Provider gateway](./CONFIGURATION.md#provider-gateway)).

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

`set-key` reads the upstream API key from a hidden prompt or stdin and stores it
in the macOS Keychain via `security` (never as a CLI flag and never in a plain
file). On Linux and Windows it prints the environment variable name to export
for the daemon instead.

## theme

```bash
rove theme list                                  # alias: ls
rove theme add <url|path> [--name|-n <name>] [--force|-f] [--use]
rove theme import [ghostty|kitty|alacritty|wezterm] [--list] [--name|-n <name>] [--force|-f] [--no-use]
rove theme use <name>                            # a bundled or installed theme
rove theme remove <name>                         # alias: rm
```

User themes land in `~/.rove/themes/` and can shadow a bundled name. `add` takes
a theme JSON, a terminal color scheme, a theme package directory, or a package
bundle such as `https://rove.run/themes/zen.package.json`. `import`
auto-detects local Ghostty, Kitty, Alacritty, and WezTerm configs and switches
to the imported theme unless `--no-use` is passed. Switching (`add --use`, or
`import`, or `use`) makes the theme the light and dark pick, or only the pick for the
mode it declares with `"mode"`. A running TUI and an open web page follow within a
second, with no restart or reload; `list` ends with the two picks in use. Bundled themes can't be
removed. See [Themes](./themes.md).

## repo

```bash
rove repo show [path]
rove repo set [path] [--init-script <text> | --init-script-file <path>]
                    [--init-prompt <text> | --init-prompt-file <path>]
                    # at least one of the four
rove repo unset [path] [--init-script] [--init-prompt]
```

Sets a per-user init override for a repo. If the repo commits its own
`.rove/init.sh` / `.rove/init-prompt.md`, those win. Path defaults to the current directory. `unset` with
no flag clears both.

## skill

```bash
rove skill install [--agent ENGINE]…
rove skill status
rove skill print                                 # print the SKILL.md itself
```

Installs the Rove agent skill, which teaches a coding agent to drive
`rove api`. Settings → Engines in the TUI and web shows the same per-engine
state with an Install button; this verb is the shell route. Rove copies the SKILL.md bundled with this build into the
user-level skills dir of every engine set up on this machine (Claude Code,
Codex, Copilot, Pi, OpenCode, Cursor, and the others whose skills dir Rove
knows). No Node or network needed. `--agent` takes a Rove engine id
(`claude`, `codex`, …) and may repeat to narrow the set.

`status` lists each engine with its own state (current, out of date, or not
installed). Copies that are already installed refresh themselves when the
daemon starts after an upgrade; Rove never adds a copy you didn't ask for.
With the Rove Claude Code plugin enabled, Claude is skipped: the plugin ships
its own copy.

For an agent Rove doesn't know, save the skill yourself:
`rove --skill > <skills dir>/rove/SKILL.md`.

`rove --skill` (top-level flag) is shorthand for `rove skill print`: it dumps
the bundled SKILL.md to stdout so an agent can learn the `rove api` surface in
one command, e.g. prompt your agent with ``read `rove --skill` then fan out
tasks``, no pre-installed skill required.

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
rove plugin pane open --plugin <id> --entrypoint <pane-id>   # equivalent form
```

Changes apply to a running daemon without a restart. Writing one:
[Plugin authoring](./PLUGIN-AUTHORING.md). Marketplace:
<https://github.com/topics/rove-plugin>.

## doctor

```bash
rove doctor [--report] [--fix] [--kill-orphans]
```

Read-only check of your build (including install integrity and a stale bundled
Bun), terminal, git, engine CLIs and logins, the engine hook channel, daemon,
running sessions, processes left behind by a PTY session that died without
Rove seeing it, leftover pre-v0.8 tmux sessions, node-pty's macOS
`spawn-helper` exec bit, agent skill, and state files. The terminal section names
`TERM`/`TERM_PROGRAM`/`COLORTERM`, whether you are inside a multiplexer (tmux,
zellij, screen — all three rewrite keys on the way in), and asks the terminal
live whether it speaks the kitty keyboard protocol. That last answer settles
keyboard reports on its own: without the protocol, `ctrl+h`/`ctrl+j` arrive as
plain C0 bytes and the two split chords cannot be encoded at all (see
[Keybindings](./KEYBINDINGS.md)). Piped output skips the live probe rather
than writing escape bytes into the pipe. Every registered engine gets a
row — the built-ins plus any engine you added — so a login Rove can't read is
reported as such rather than as a missing account. Claude Code, Codex and
Copilot rows also name the installed CLI's version (`--version`), skipped when
the launch command points at a wrapper of your own. The plain run never changes
anything. `--report` also writes a bug bundle (diagnosis + recent logs + env)
and prints its path; attach that to bug reports.

`--fix` walks the remedies for whatever the diagnosis found, one at a time:

- **Safe fixes run after a per-fix `y/N`** — each shows the exact command
  before asking (e.g. `rove daemon restart` for a stale/dead daemon or a dead
  hook channel, `rove skill install` for a missing/stale agent skill, `chmod
  755` on a node-pty `spawn-helper` that lost its exec bit). Nothing
  is batched; declining one fix never skips the next prompt.
- **Risky remedies are printed, never executed** — anything that kills live
  sessions (`rove reset`, closing engine tabs) or needs a human (installing
  git/Node.js, engine logins) is shown with the step and why doctor won't run
  it. Without a TTY (`--fix` in a script), nothing at all is executed.

`--kill-orphans` ends the process groups listed under `orphans:` — SIGTERM,
then SIGKILL on whatever survives. It is a separate flag rather than a `--fix`
entry because the report cannot tell a leak from a process you backgrounded on
purpose from a Rove terminal and then closed the tab on: both are reparented to
init with a dead group leader. Run the plain report, read the list, then pass
the flag. See [Troubleshooting](./TROUBLESHOOTING.md).

The remedies mirror [Troubleshooting](./TROUBLESHOOTING.md) — `--fix` is that
page's executable half.

## reset

```bash
rove reset [--hard] [--yes]
```

Recovers a wedged install: stops the daemon and the PTY host (ending all
background sessions), and also stops any pre-v0.8 tmux sessions the retired
runtime left behind. It also clears the frozen-session store, so the next host
comes up empty instead of restoring the scene you just ended.
**Never touches git worktrees.**

`--hard` additionally deletes two files outright:

- `~/.rove/tasks.json` — the task index.
- `~/.config/rove/state.json` — the whole settings file `rove config` opens,
  not a UI-only slice of it. That means your **saved projects**, every
  **custom engine** you registered (`customEngineIds` and the
  `engineCommand.*` / `engineName.*` entries that define them — this file is
  the only place they exist), your **theme**, **default engine**,
  **language**, and the **onboarding** flag, so the wizard runs again. None
  of it is recoverable, and the saved-project backfill cannot help because
  `--hard` deletes the task index in the same run.

The confirmation prints the real list with counts before anything happens.
Reset asks for it unless `--yes` (`-y`). Without a terminal to prompt on,
`--yes` is **required**: a non-interactive `rove reset` without it prints the
plan, changes nothing, and exits `2` rather than reporting success for a run
that did nothing.

## daemon

```bash
rove daemon status     # status JSON; exit 1 when nothing is running
rove daemon start      # run in the FOREGROUND (this process becomes it)
rove daemon start --resident   # same, and never idle-stop (headless host)
rove daemon stop
rove daemon restart    # stop, then respawn in the background
rove daemon relay [--pty] [--preamble]  # bridge stdin/stdout to the daemon (or PTY host) socket for SSH forwarding
```

Bare `rove daemon` defaults to `status`.

The daemon auto-starts when the TUI or `rove api` needs it, so `start` is
mainly for debugging. Logs are at `~/.rove/daemon.log`; read them first when
something's wrong.

### Headless hosts: `--resident`

By default the daemon stops a few seconds after the last TUI quits (unless a
live session or an enabled routine holds it). On a devbox or VPS where agents
run with no terminal attached, start it `--resident` instead: it never
idle-stops, and agents keep being dispatched, watched and landed through
`rove api` while nobody is looking.

Residency survives restarts. A resident daemon leaves `daemon.resident` beside
its pidfile, so `rove daemon restart`, Settings → Dev → **Restart backend**,
and an autospawn after a crash all come back resident. Only an explicit
`rove daemon stop` (or stopping the service) clears it.

### Start at login: `autostart`

```sh
rove daemon autostart on    # start the daemon, resident, every time you log in
rove daemon autostart off   # stop doing that; the running daemon is left alone
rove daemon autostart       # say which it is
```

After a reboot the daemon is then up without anyone opening Rove: routines
run, other machines that registered this one reconnect, and `rove --web` and
the phone apps find it. Sessions are still reopened when you look at them
([SESSIONS.md](SESSIONS.md#what-survives)); nothing is relaunched at login.

| System | What `on` writes |
| --- | --- |
| Linux | `~/.config/systemd/user/rove.service`, enabled. It starts at login; `loginctl enable-linger $USER` makes that boot. |
| macOS | `~/Library/LaunchAgents/run.rove.daemon.plist`, loaded at the next login. |
| Windows | A `Rove` value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. It runs when you sign in, with no window. |

The entry names this install's path and, on Linux and macOS, the `PATH` of the
shell you ran `on` in, so engines, `git` and `gh` are found the way they are
in your terminal. Run `on` again after moving the install. A unit file at that
path that does not start the Rove daemon is left as it is and reported.

Headless, the requests that need a front-end answer honestly instead of
hanging: `rove api prompt` returns `reason: "no-gui"` at once, and
`pane-open`/`pane-close` report `reached: false`.

> **Working on Rove itself?** Restart after editing daemon/orchestrator/engine
> code — Bun doesn't hot-reload. `rove daemon restart` reloads the daemon; an
> attached TUI is told the code is being swapped and offers `ctrl+a` `r` to
> reload itself too. Settings → Dev → **Restart backend** does both in one
> step. Hosted engine sessions live in the PTY host and survive all of it.

## machine

```bash
rove machine add <ssh-target>   # register a machine (--alias, --port, --identity, --yes)
rove machine doctor [alias]     # re-check registered machines and offer fixes
rove machine update [alias]     # update Rove there and restart its daemon; every machine without an alias
rove machine remove <alias>     # forget it; nothing on that machine is touched
rove machine list
rove machine tunnel <alias>     # keep a reverse tunnel so <alias> can reach this machine
rove machine inbound [allow|deny <class>]   # what other machines' hubs may run here
rove machine primary [<path>] [--clear]     # the checkout a repo id resolves to here
rove machine mcp <alias> [<name> <url> | <name> --clear]   # MCP servers there to forward into sessions whose workspace is there
rove machine sandbox-exec [-t] <id> <command>  # run a command in an E2B sandbox (`ssh` for a sandbox machine)
```

The other computers running Rove, each reached over SSH. Walkthrough and
options: [Machines](MACHINES.md).

## weixin

```bash
rove weixin login           # show a QR code; scan it in WeChat to bind
rove weixin status          # binding, allowed senders, reply windows, undelivered pushes
rove weixin allow <user-id> # let another WeChat user send commands
rove weixin deny <user-id>
rove weixin logout          # remove the binding and its credentials
rove weixin send "text"     # message the owner from a script or agent (--file, --subject, stdin; --attach <path> for a picture or file)
rove weixin agent           # the WeChat agent and its conversations; `agent <task-id>` uses an existing task
```

Lets you ask for task status, message a task's agent and start tasks from
WeChat, and get a message when a task needs you. The running daemon does the
messaging. See [WeChat](./WEIXIN.md).

## lark

```bash
rove lark connect [--brand feishu|lark]   # set up lark-cli's app if needed, check the bot, allow yourself
rove lark status            # bot, allowed senders, tone, the agent's task
rove lark allow <open_id>   # let another person talk to the agent
rove lark deny <open_id>
rove lark tone [text]       # how the agent sounds; no text resets it
rove lark disconnect        # stop listening
```

DM the bot or @ it in a group to talk to your own agent; it answers in the
thread and starts tasks. See [Lark](./LARK.md).

## inbox

```bash
rove inbox token add --name <name> [--id <id>] [--agent] [--to routine:<id>] [--rate 2/s] [--burst 5] [--daily N] [--expires 30d] [--server URL] [--json]
rove inbox token list [--json]
rove inbox token revoke <id>
rove inbox rotate [--server URL] # new address and key; old ones stop working (--server: your own relay)
rove inbox send <url> --pubkey <key> --token <token> [--kind notify|agent] [--text <text>] [--image <file>]...   # text from stdin without --text
```

An end-to-end encrypted address on Rove's relay that outside agents post to.
Each message is a row in the External messages workspace: a `notify` is only
shown, an `agent` message starts your default engine on it, and only for a
token made with `--agent` (`--to` starts that routine instead). `--name` is what you read and can be
any language; `--id` is the handle `revoke` takes (lowercase ASCII, made from the name when omitted).
`token add` prints the token once,
with the prompt to give the sending agent. See
[Routines § the inbox](ROUTINES.md#let-an-outside-agent-post-to-it-the-inbox).

## feedback

```bash
rove feedback --title <text> (--body <text> | --body-file <path>) [--kind bug|idea|question]
```

Files a GitHub issue on the Rove repo via `gh issue create` (needs `gh auth login`)
and prints its number and URL. `--kind` picks the label: `bug` (default),
`idea` (`enhancement`) or `question`. Rove appends an environment block to the
body: its version, OS and architecture, install kind and default engine.
`--body-file -` reads the body from stdin.

When `gh` is missing, signed out or cannot create the issue, nothing is lost:
the command prints why and a prefilled new-issue link to open in a browser,
and the hint to run `gh auth login`.

To have an agent interview you and file it, use **Report a problem** in the
command palette (TUI and web) or Settings → Feedback in the web UI.

## Internal subcommands

Not in `--help`, listed so they aren't a mystery if you see them:

- **`rove pty-host`.** The process that owns embedded terminals so they
  survive TUI exits and daemon restarts. Spawned automatically.
- **`rove hook <verb>`.** Fired by an engine's own hooks to report activity.
  It always exits 0 and never starts the daemon, so it can't fail your engine.
  Two verbs are user-facing: **`rove hook cleanup`** removes Rove's
  settings-managed hooks from `~/.claude/settings.json` after the Claude Code
  plugin takes over (see
  [Configuration → Claude Code plugin](CONFIGURATION.md#claude-code-plugin)),
  and **`rove hook setup`** is deprecated and now performs cleanup only: it
  removes the legacy `WorktreeCreate` sync hook, sets `externalWorktreeSync`
  to `off`, prints what it did, and exits 0.

## Exit codes

- **0.** Success, including "already in that state" (`daemon stop` with no
  daemon).
- **1.** Runtime failure: `rove add` on a non-repo, no editor found, no
  daemon for `daemon status`, plugin errors.
- **2.** Bad invocation: unknown command, verb, or flag; missing value.
  Always comes with usage text.

`rove api` is the JSON-first surface (JSON on stdout, a JSON error envelope on
stderr). Everything else prints human text. For machine-readable task data
without a daemon, use `rove export --json`.

## Environment variables

Only the `ROVE_*` environment namespace is supported.

| Variable | What it does |
|---|---|
| `ROVE_HOME_DIR` | Move Rove's home-rooted task/runtime data; platform settings and engine-owned history keep their own locations |
| `ROVE_OPEN_EDITOR` | Command that opens a worktree in a GUI editor (`code`, `cursor`, …) |
| `ROVE_DEV=1` | Mark a developer checkout; hides the update chip |
| `ROVE_DEBUG=1` | Print full startup errors instead of one line |
| `ROVE_WEIXIN_BASE_URL` | iLink endpoint `rove weixin login` uses (default `https://ilinkai.weixin.qq.com`); for testing against a fake server |
| `ROVE_TASK_ID` / `ROVE_TAB_ID` | Set inside tabs Rove opens; how `rove api` verbs resolve the calling task |
| `ROVE_FILETREE_WATCH=0` | Turn off the Files pane's worktree watcher; `r` becomes the only refresh |
| `ROVE_RPC_TIMEOUT_MS` | Deadline for one daemon RPC (default 20000; `0` or negative waits forever) |
| `ROVE_CONNECT_TIMEOUT_MS` | Deadline for opening a connection to the daemon or PTY host (default 5000; `0` or negative waits forever) |
| `ROVE_DAEMON_IDLE_GRACE_MS` | Grace before a daemon with no attached GUI stops itself (default 3000ms) |
| `ROVE_HOOK_DEBUG=1` | Print engine-hook failures to stderr instead of swallowing them |



`ROVE_OPEN_EDITOR` wins over Rove's auto-detection, and it's separate from the
`editor.*` settings, which pick your TTY editor.

## Where state lives

Product data lives under `~/.rove/`, or beneath the home selected by `ROVE_HOME_DIR`:

- `tasks.json`: the task index
- `worktrees/<repo-key>/<task-slug>/`: managed worktrees
- `weixin/`: the WeChat binding (credentials, owner-only); see
  [WeChat](./WEIXIN.md#where-things-live)
- `themes/`, `settings/keybindings.yaml`, issues, notes, and automations
- daemon and PTY sockets, pid files, logs, and plugin data

Settings live in `~/.config/rove/state.json`. New hosts create only canonical
runtime names. Until the next minor release, clients can reattach to a live
pre-rename host after the canonical connection fails. The old host retains its
boot-time code and endpoint until it exits or you run `rove reset`.
State migration never overwrites canonical data or creates legacy links.
After import, non-live source files move to canonical paths or, when those
paths already exist, to `.rove/migration-conflicts/`. Live runtime files and
existing Git worktrees retain their addresses; cleanup retries at daemon startup.
