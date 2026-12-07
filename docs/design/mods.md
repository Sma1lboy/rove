# Mods

Status: v1 shipped (manifest + CLI + daemon runtime + marketplace page).
Developer-facing contract/reference: [../MOD-AUTHORING.md](../MOD-AUTHORING.md).
Native UI that the TUI and the web both draw: [mod-process.md](./mod-process.md).
Model: a manifest plus argv commands, with the host CLI as the mod API.

## Philosophy

A mod is a directory with a `rove-mod.toml` manifest and argv commands
Rove can launch. There is **no required mod SDK**: the whole `rove` CLI
(every `rove api` verb) and the daemon socket are the mod API. Rove owns the host
surface — install, validation, event dispatch, env injection, run logs. The
mod owns its language, dependencies, and durable state.

Mods exist so the core stays lean: workflows that don't belong in every
install (notifications, issue-tracker bridges, layout bootstrap) become
shareable packages instead of feature requests.

The manifest shape follows the convention the wider terminal-agent plugin
ecosystem already uses (~400 public repos as of 2026-07), which keeps porting
an existing plugin to a manifest rename plus swapping the callback CLI for
`ROVE_*`/`rove api`.

## Manifest — `rove-mod.toml`

```toml
id = "example.notify"            # letters/digits/dot/colon/underscore/hyphen
name = "Notify"
version = "0.1.0"
min_rove_version = "0.8.23"      # oldest Rove this mod works on; install refuses older
description = "…"                # optional
platforms = ["macos", "linux"]   # optional; item-level `platforms` overrides

[[build]]                        # GitHub install only, after preview confirm
command = ["bun", "install"]

[[startup]]                      # once per daemon start, after socket is ready
command = ["node", "restore.js"]

[[actions]]                      # invoked on demand: rove mod action invoke <id>.<action>
id = "test"                      # local id, no dots
title = "Send a test notification"
command = ["sh", "notify.sh", "test"]

[[events]]                       # fired by the daemon on derived events
on = "agent.turn-complete"
command = ["sh", "notify.sh"]

[[panes]]                        # a terminal tab in the task workspace
id = "git"
title = "lazygit"
command = ["lazygit"]            # cwd = the task worktree; use $ROVE_MOD_ROOT/... for mod files

[[pages]]                        # a React page in the content pane, listed on the rail
id = "board"
title = "Board"
entry = "page.tsx"               # default export: (host) => Page
```

`[[pages]]` is the one in-process surface: the TUI imports the module
(`tui-react/pages/load-mod-pages.ts`) and renders it from the page
registry (`tui-react/pages/registry.ts`) that also holds the host's own
pages. OpenTUI's Bun runtime plugin maps the module's `react` /
`@opentui/*` imports onto the host's instances, so there is one React. The
rest of Rove reaches a page only through the host API object
(`tui-react/pages/host-api.ts`).

Kanban and Issues are **first-party mods** (`src/bundled-mods/`): the
same `(host) => Page` factories, compiled into Rove instead of imported at
runtime, registered as `bundled:<id>` only while installed. Installed ids live
in `~/.rove/builtin-mods.json` (`rove-daemon/src/mods/builtin-mods.ts`), so
the TUI, the web and the daemon agree; none is installed by default. An architecture test keeps them to the
installed-mod contract (runtime imports: the shared runtime and their own
files). The issue-board columns, the event-feed rows and the copy they share
with `rove --web` stay in core and reach them through `host.issues`.

`command` is argv — never run through a shell. Parsing/validation:
`packages/rove-daemon/src/mods/manifest.ts` (unknown event names are a
warning, not an error, for forward compat).

## Events (v1)

Beyond the product-layer table below, mods subscribe to the full
engine-agnostic agent lifecycle — `session.*`, `turn.*`, `tool.*`,
`attention.*`, `context.*-compact`, `subagent.*` — normalized across
Claude Code and Codex. Catalog, payload envelope, and gating:
[mod-events.md](./mod-events.md).

Derived from daemon push channels by `mods/events.ts` (channels are
last-value state; the reducer emits edges, and the first `task.snapshot`
after daemon start is baseline — no replay storms):

| event | source |
|---|---|
| `task.created` / `task.deleted` | `task.snapshot` diff |
| `worktree.created` | `task.jobs` ensureWorktree → done |
| `agent.running` / `agent.idle` / `agent.turn-complete` / `agent.permission-needed` / `agent.rate-limited` / `agent.error` | `engine-state` transitions, per task+tab |
| `agent.rate-limit-recovered` | first `turn_complete` after `rate_limited`, per task+tab |

## Runtime env contract

Injected for every mod command (`mods/env.ts`; shared by the daemon
host and `rove mod action invoke`):

- `ROVE_BIN_PATH` — exec this to call back into Rove (portable across dev/packaged)
- `ROVE_SOCKET_PATH` — daemon socket, for raw JSON requests
- `ROVE_HOME_DIR` — passed through so sandbox daemons keep their isolation
- `ROVE_MOD_ID`, `ROVE_MOD_ROOT`
- `ROVE_MOD_CONFIG_DIR` — user-editable config (`.env` etc.); survives reinstall
- `ROVE_MOD_STATE_DIR` — mod-owned runtime state; survives reinstall
- events: `ROVE_MOD_EVENT`, `ROVE_MOD_EVENT_JSON`, plus plain
  `ROVE_MOD_TASK_ID` / `ROVE_MOD_TASK_TITLE` so shell mods skip JSON
- startup: `ROVE_MOD_EVENT=startup`
- actions: `ROVE_MOD_ACTION_ID`, `ROVE_MOD_INVOKE_CWD` (where the user
  ran the invoke — "the repo I mean"), extra CLI args appended to argv

Do not store durable state under `ROVE_MOD_ROOT`: GitHub installs are
managed checkouts, replaced on reinstall.

## Install / registry / layout

`rove mod install owner/repo[/subdir]` (GitHub shorthand only): clone →
parse manifest → preview commands + confirm (`--yes` to skip, refused
non-interactively without it) → run `[[build]]` → move under
`~/.rove/mods/<id>/checkout/` → register. `rove mod link <dir>` for
local authoring (no build; your tree, your build). `uninstall` removes the
managed checkout but keeps `config/` + `state/`; `unlink` never touches files.
`mod outdated` compares a GitHub install's checkout HEAD with the remote
HEAD, and `mod update` reinstalls it; linked mods are never touched.

Registry: `~/.rove/mods.json`, written by the CLI, every TUI and the web
bridge through `updateModRegistry` (one lock, each change applied to the
file as it is then). The daemon
(`mods/runtime.ts`, wired in `daemon/server.ts`) stat-polls it (not
`fs.watch` — macOS FSEvents can permanently drop writes landing in its async
startup window), so install/enable/disable apply to a running daemon without
a restart. Run log:
`~/.rove/mods/<id>/log.jsonl` (`rove mod log <id>`), stdout/stderr
capped at 8 KB per run.

Trust model: mods are ordinary code running as you; Rove validates the
manifest and previews commands but does not sandbox or review.

## Marketplace

Zero infrastructure: the GitHub topic is **`rove-mod`**.
The landing page (`packages/rove-landing/mods.html`, rove.run)
queries GitHub's repo search client-side and lists tagged public repos;
first-party examples live in [Sma1lboy/rove-mods](https://github.com/Sma1lboy/rove-mods) (topic-tagged, so the repo auto-lists) and also seed the list per-mod. No
submission, no review queue. If the unauthenticated search rate limit ever
bites, the upgrade path is a small Cloudflare worker index (~400 lines).

## Panes

`rove mod pane open <mod-id>.<pane-id>` (defaults to the active task)
→ `tab.open` RPC → the daemon validates and broadcasts → the TUI hosting the
task places the pane. Default placement is **`split`** (owner semantics
2026-07-29): the pane joins the focused chattab's split group beside the
engine. `placement = "tab"` opens a separate
self-closing command tab instead; overlay/popup are tolerated with a warning
and treated as split. Falls back to a tab when the active tab can't host a
split (content tab / min-pane-size gate). The pane's cwd is the task
worktree;
`$ROVE_MOD_ROOT` in command elements is expanded by the CLI, and the
mod env contract rides an `env` prefix inside one script run by the
user's login shell with `-ilc`, so no
tab/PTY schema knows about mods. Trust: same boundary as `pty.open` —
the daemon socket already grants argv execution.

## In-TUI entry points

`ctrl+e` (the tab picker) lists every enabled mod's panes after the
engines and the shell — picking one opens it with the pane's placement.
Launch composition is shared with the CLI (`mods/pane-command.ts`).

## Keybindings

Users bind their own chords to mod panes/actions via the `mods:`
section of `~/.rove/settings/keybindings.yaml`
(`ctrl+g: pane:examples.lazygit.git`) — Rove ships no default mod chords.
Mechanics + resolution record: docs/KEYBINDINGS.md §Mod chords.

## Deferred (v2+, deliberate)

- **Pane placements** beyond `split`/`tab` (overlay / popup) and Windows
  pane support (the wrap is a POSIX login shell's `-ilc`).
- **Link handlers** — needs the terminal URL-click plumbing.
- **Richer context JSON** (active task, selection) on action invokes.

## What the ecosystem says people actually build

Survey of ~400 public terminal-agent plugin repos (2026-07-28), by demand
signal:

1. **Notifications / remote monitoring** — the biggest cluster by far
   (ntfy/Telegram bridges, macOS toasts, phone PWAs, mobile relays; top repos
   1.2k/325/148/145 stars). Rove: `examples.notify`; the attention inbox
   covers the in-TUI half natively.
2. **Worktree/workspace bootstrap** — declarative layouts, worktree-from-PR/
   issue/Linear, copy-env-into-worktree, per-project setup. Rove:
   `examples.github-start`, `examples.worktree-include`; `.rove/init.sh`
   already covers in-worktree setup.
3. **Sidebar tools in panes** — file viewers, lazygit, kanban boards, PR
   review TUIs. Mod panes (`[[panes]]`) host these.
4. **Session/agent management** — handoff between engines, session parking,
   auto-rename, usage dashboards. Rove ships auto-title, quota-resume, and
   telemetry natively; the gap is third-party experimentation space.
5. **Navigation/pickers** — fuzzy switchers, vim-style pane nav. Mostly
   TUI-internal for Rove; revisit with panes.
