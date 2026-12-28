# Manifest and environment

Complete schema for `rove-mod.toml` and the `ROVE_MOD_*` environment variables passed to every mod command.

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

[[shutdown]]                              # at daemon stop; at most 3s, a larger timeout_ms is cut to 3s
command = ["node", "flush.js"]

[[actions]]                               # rove mod action invoke you.example.greet [args…]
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
command = ["node", "$ROVE_MOD_ROOT/board.js"]

[[pages]]                                 # experimental TUI React page on the rail
id = "board"
title = "Board"
entry = "page.tsx"
order = 40                                # built-ins sit at 10/20/30
action = "kanban.open"                    # optional chord claim

[process]                                     # long-lived TUI + web UI process
command = ["bun", "mod.ts"]

[[spaces]]                                # a web page with its own data, see Spaces
id = "board"
title = "Release board"
icon = "rocket"                           # a Rove icon name
dir = "web"                               # holds index.html
sessions = "own"                          # own (default) | repo:<absolute path> | all
placement = "chat"                        # optional: goes above a session's chat, not in the sidebar; needs Rove 0.9.356

[[settings]]                              # rendered in Settings → Mods, saved to .env
key = "YOU_EXAMPLE_MODE"
label = "Mode"
type = "enum"                             # string | number | boolean | enum | secret
options = ["fast", "fancy"]
default = "fast"                          # UI pre-fill only; pass fallback when reading

[[widgets]]                               # iPhone widget, see Mod widgets
id = "today"
title = "My to-do"
command = ["node", "read-todo.mjs"]       # prints one JSON object, then exits
layout = "layout.json"
watch = ["todo.md"]
fields = { left = { type = "number", visibility = "lock" } }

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

- `command` is direct argv (no shell) for `build`, `startup`, `shutdown`, `actions`, and `events`. `[[panes]]` runs through the user's login shell (`$ROVE_MOD_ROOT` expands, cwd is the session worktree).
- `platforms` accepts `macos`, `linux`, `windows`. Unsupported mods stay listed in Settings as `not supported on this platform`.
- `[[settings]]` keys must be plain env var names and cannot be process-steering vars (`PATH`, `HOME`, `SHELL`, `LD_*`, `DYLD_*`, `NODE_OPTIONS`, `BASH_ENV`, `GIT_SSH_COMMAND`, `EDITOR`, `PAGER`). Use `type = "secret"` to mask tokens.

## Environment contract

Every mod command receives these variables (config `.env`, state dir, and `log.jsonl` are `0600`/`0700`):

| Variable | Meaning |
|---|---|
| `ROVE_BIN_PATH` | Rove to exec for callbacks. On Windows it can be a `.js` file: run it with your own runtime (`process.execPath`), or use the SDK, which does |
| `ROVE_SOCKET_PATH` | Daemon unix socket for raw JSON requests |
| `ROVE_HOME_DIR` | Non-default Rove home (pass through to child calls) |
| `ROVE_MOD_ID`, `ROVE_MOD_ROOT` | Mod id and install directory (read-only) |
| `ROVE_MOD_CONFIG_DIR` | User config dir (`.env`); survives updates |
| `ROVE_MOD_STATE_DIR` | Durable mod state dir; survives updates |
| `ROVE_MOD_EVENT`, `ROVE_MOD_EVENT_JSON` | Event name (`startup`/`shutdown`/`mod`) and envelope |
| `ROVE_MOD_TASK_ID`, `ROVE_MOD_TASK_TITLE` | Target session id and title (panes omit title) |
| `ROVE_MOD_ACTION_ID`, `ROVE_MOD_INVOKE_CWD` | Invoked action id and caller cwd |
| `ROVE_MOD_WIDGET_ID` | Widget id, for a `[[widgets]]` command |
| `ROVE_MOD_ENTRYPOINT_ID` | Pane entrypoint id (cwd is session worktree) |

When a mod calls `rove api add` with a prompt, `send` (except `--plain`), or `dispatch` (including SDK `dispatch()`), keep both `ROVE_MOD_ID` and `ROVE_MOD_ROOT` in the environment. Rove adds a unique mod header to the engine input. Web chat uses the local inbound log to replace that header with the manifest name and shows the mod id on hover. This is a display hint, not authorization. Once the log entry expires the header remains visible as text.

Never store durable state inside `ROVE_MOD_ROOT`; updates replace that directory.
