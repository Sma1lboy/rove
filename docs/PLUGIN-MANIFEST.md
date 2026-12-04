# Manifest and environment

Complete schema for `rove-plugin.toml` and the `ROVE_PLUGIN_*` environment variables passed to every plugin command.

## Manifest reference

```toml
id = "you.example"                        # letters/digits/./:/_/-
name = "Example"
version = "0.1.0"
min_rove_version = "0.8.24"
description = "…"                         # optional
icon = "icon.svg"                         # optional SVG under 32 KB
platforms = ["macos", "linux", "windows"] # optional; item-level overrides allowed

[[build]]                                 # runs on GitHub install (skipped by link)
command = ["npm", "install"]

[[startup]]                               # once per daemon start; default timeout 30s
command = ["node", "restore.js"]
timeout_ms = 30000                        # 100..600000

[[shutdown]]                              # at daemon stop; default timeout 3s
command = ["node", "flush.js"]

[[actions]]                               # rove plugin action invoke you.example.greet [args…]
id = "greet"                              # local id, no dots
title = "Say hello"
command = ["sh", "greet.sh"]

[[events]]                                # async observer (see Event catalog)
on = "agent.turn-complete"
command = ["sh", "notify.sh"]

[[panes]]                                 # terminal pane in session worktree
id = "board"
title = "Board"
placement = "split"                       # split (default) | tab
command = ["node", "$ROVE_PLUGIN_ROOT/board.js"]

[[pages]]                                 # experimental TUI React page on the rail
id = "board"
title = "Board"
entry = "page.tsx"
order = 40                                # built-ins sit at 10/20/30
action = "kanban.open"                    # optional chord claim

[mod]                                     # long-lived TUI + web UI process
command = ["bun", "mod.ts"]

[[settings]]                              # rendered in Settings → Plugins, saved to .env
key = "YOU_EXAMPLE_MODE"
label = "Mode"
type = "enum"                             # string | number | boolean | enum | secret
options = ["fast", "fancy"]
default = "fast"                          # UI pre-fill only; pass fallback when reading

[[file_handlers]]                         # claim Files-pane opens by filename regex
pattern = "\\.(png|jpg)$"
action = "greet"

[[engines]]                               # contribute a coding CLI
id = "aider"                              # cannot shadow built-in or shipped engines
name = "Aider"
command = ["aider"]
# process_names = ["aider-core"]
# first_message_delivery = "paste"        # argv (default) | paste
# model_flag = "--model"
# models_command = ["aider", "--list-models"]  # 1 id or id<TAB>label per line, cached 15m
# permission_bypass_flag = "--yes-always"
# protocol = "acp"                        # Agent Client Protocol over stdio

[engines.identity]
short_name = "Aider"

[[engines.rules]]                         # screen-state rules, first match wins
state = "blocked"                         # blocked | working | idle
all = ["(y)es/(n)o"]                      # also: any = [...], line_regex = [...], bottom_lines = 12
```

- `command` is direct argv (no shell) for `build`, `startup`, `shutdown`, `actions`, and `events`. `[[panes]]` runs through the user's login shell (`$ROVE_PLUGIN_ROOT` expands, cwd is the session worktree).
- `platforms` accepts `macos`, `linux`, `windows`. Unsupported plugins stay listed in Settings as `not supported on this platform`.
- `[[settings]]` keys must be plain env var names and cannot be process-steering vars (`PATH`, `HOME`, `SHELL`, `LD_*`, `DYLD_*`, `NODE_OPTIONS`, `BASH_ENV`, `GIT_SSH_COMMAND`, `EDITOR`, `PAGER`). Use `type = "secret"` to mask tokens.

## Environment contract

Every plugin command receives these variables (config `.env`, state dir, and `log.jsonl` are `0600`/`0700`):

| Variable | Meaning |
|---|---|
| `ROVE_BIN_PATH` | Rove binary to exec for callbacks |
| `ROVE_SOCKET_PATH` | Daemon unix socket for raw JSON requests |
| `ROVE_HOME_DIR` | Non-default Rove home (pass through to child calls) |
| `ROVE_PLUGIN_ID`, `ROVE_PLUGIN_ROOT` | Plugin id and install directory (read-only) |
| `ROVE_PLUGIN_CONFIG_DIR` | User config dir (`.env`); survives updates |
| `ROVE_PLUGIN_STATE_DIR` | Durable plugin state dir; survives updates |
| `ROVE_PLUGIN_EVENT`, `ROVE_PLUGIN_EVENT_JSON` | Event name (`startup`/`shutdown`/`mod`) and envelope |
| `ROVE_PLUGIN_TASK_ID`, `ROVE_PLUGIN_TASK_TITLE` | Target session id and title (panes omit title) |
| `ROVE_PLUGIN_ACTION_ID`, `ROVE_PLUGIN_INVOKE_CWD` | Invoked action id and caller cwd |
| `ROVE_PLUGIN_ENTRYPOINT_ID` | Pane entrypoint id (cwd is session worktree) |

Never store durable state inside `ROVE_PLUGIN_ROOT`; updates replace that directory.
