# Architecture

![Stateless clients connect to rove-daemon for tasks, worktrees, and routines, while the standalone PTY Host independently owns live engine CLIs and survives TUI exits and daemon restarts](assets/reference/architecture-topology.svg)

## Where things run

```mermaid
flowchart LR
  subgraph phone["Phone"]
    app["iOS / Android app"]
    wxapp["WeChat"]
  end

  subgraph laptop["Your machine"]
    tui["TUI and rove api<br/>(you, scripts, agents)"]
    browser["Browser page"]
    desktop["Desktop app"]
    bridge["rove-bridge<br/>(rove --web)"]
    core["Daemon<br/>tasks, issue store,<br/>PR poller, machine hub"]
    routines["Routines<br/>(cron, run by the daemon)"]
    pty["PTY Host<br/>engine CLIs in git worktrees<br/>Claude Code, Codex, ..."]
  end

  subgraph other["Another machine (over SSH)"]
    rhost["Its own daemon, routines,<br/>PTY Host and engine CLIs<br/>in git worktrees"]
  end

  github["GitHub"]
  cloud["Cloud (planned)<br/>hosted daemon and engines"]

  app -->|"Tailscale or<br/>Cloudflare tunnel"| bridge
  browser --> bridge
  desktop --> bridge
  tui --> core
  tui --> pty
  bridge --> core
  bridge --> pty
  wxapp -->|"iLink Bot API<br/>(daemon polls)"| core
  routines --> core
  core --> pty
  core -->|"gh"| github
  core -->|"SSH-forwarded sockets"| rhost
  core -.->|"planned"| cloud

  classDef client fill:#dbeafe,stroke:#2563eb,color:#111
  classDef engine fill:#ffedd5,stroke:#ea580c,color:#111
  classDef routine fill:#dcfce7,stroke:#16a34a,color:#111
  class app,wxapp,tui,browser,desktop client
  class pty,rhost engine
  class routines routine
  classDef planned fill:#fff,stroke:#6b7280,stroke-dasharray:5 5,color:#374151
  class cloud planned
```

- **Clients** (blue) hold no state. The TUI and `rove api` use the daemon and PTY Host unix sockets; the browser page and phone apps go through `rove-bridge` ([WEB.md](./WEB.md), [IOS.md](./IOS.md), [ANDROID.md](./ANDROID.md)); WeChat is [a bot the daemon polls](./WEIXIN.md).
- **Daemon** owns tasks, worktrees, the issue store, PR status (via `gh`) and the machine hub. **Routines** fire from its scheduler, each opening an ordinary task ([ROUTINES.md](./ROUTINES.md)).
- **PTY Host** owns the engine CLIs (orange), each in its task's git worktree, and outlives the TUI and the daemon ([SESSIONS.md](./SESSIONS.md)).
- **Another machine** runs its own Rove; your daemon reaches it over SSH-forwarded sockets ([MACHINES.md](./MACHINES.md)).
- **Cloud** (dashed) is planned, not shipped: [ROADMAP.md](./ROADMAP.md).

Section 1 below zooms into the process split that diagram shows as one box each.

## 1. System shape

```mermaid
flowchart LR
  CLI["Rove CLI / API"] --> D["Daemon"]
  TUI["PureTUI Workspace Host"] --> D
  D --> O["Orchestrator + Task index"]
  D --> G["Git worktree manager"]
  CLI --> P["Standalone PTY Host"]
  TUI --> P
  P --> E["Interactive engine and shell children"]
```

The Daemon owns control-plane state. The standalone PTY Host independently owns
TUI/API interactive processes. This separation is load-bearing: a TUI exit or
daemon restart must not end standalone-host sessions.

The isolation unit for a managed Task is:

```text
Managed task = git worktree + branch + terminal tabs
```

The persisted `Task` type also supports `kind: "dir"` for a user-owned
directory or a saved repository's own checkout. It reuses its directory and does
not own a Rove-created worktree or branch. A project is a `savedRepos` entry,
not a Task; a stored `kind: "main"` row loads as `dir`.

A managed Task may span several repos: the primary stays in `repo` / `branch` /
`worktreePath`, and optional `extraRepos[]` holds the others, each with its own
worktree on the shared branch name. `taskRepos(task)` (in `rove-daemon`'s
`task-tree.ts`) is the derived view of all of them; every consumer that needs
"all repos" or "all worktree directories" (`taskWorktreePaths`) goes through it.

## 2. Package map

To find the file for one change, use [Where to look](./agents/where-to-look.md).

- `packages/rove/` — CLI and PureTUI, published as `@sma1lboy/rove`.
  - `src/cli/` — command routing, help, daemon and PTY-host process
    entrypoints (`rove api` itself is `packages/rove-api/`), layered into `api/`, `commands/`, `daemon/`, `doctor/`,
    `machine/`, `mod/`, `onboarding/`, and `runtime/`.
  - `src/engine/`, `src/orchestrator/`, `src/client/`, `src/tabs/`,
    `src/state/`, `src/machines/` — the few files of each that still depend on
    this package. The engine registry and adapters, the orchestrator and Task
    index, the tab model and saved state are in `packages/rove-core/src/`; the
    remote Orchestrator client is in `packages/rove-client/src/client/`.
  - `src/tui/` — framework-free keymap, state, terminal, file, sidebar, and
    workspace cores.
  - `src/tui-react/` — the only UI implementation: React 19 over opentui.
    `tui-react/workspace/` is layered into `actions/`, `handoff/`, `hooks/`,
    `inbox/`, `panes/`, `sidebar/`, and `tabs/` (with `tabs/hooks/`).
    `tui-react/pages/` is the page registry the rail and content pane read,
    the host API a page receives, and the loader for installed mods'
    `[[pages]]`.
  - `src/bundled-mods/` — Kanban and Issues, shipped as first-party mods
    that show only once installed (`rove-daemon/src/mods/builtin-mods.ts`):
    page factories that reach Rove only through the host API
    (`test/architecture/bundled-mods.test.ts`). The board logic and copy
    they share with `rove --web` stay in core (`state/issues/issue-board.ts`, the
    `kanban` / `workItems` catalogs).
- `packages/rove-core/` — `@sma1lboy/rove-core`, the UI-free core the CLI,
  TUI, bridge and clients share. Not published: the CLI build bundles it. It
  keeps `packages/rove/src`'s layout (`lib/` split into browser-safe `pure/`
  and `node/`, `engine/` layered into `core/`, `adapters/`, `routing/`,
  `hooks/`, `session/`, `history/`, `screen/`, and `headless/`, plus `state/`,
  `types/`, `worktree/`, `machines/`, `github/`, `exec/`, `connectors/`,
  `orchestrator/`, `tabs/`, `bots/`, `automations/`, `usage-stats/`, `verify/`,
  `env.ts`, `version.ts`, …). Modules are
  imported by their real path, `@sma1lboy/rove-core/<path>.ts`. It grows
  bottom-up: a file moves here only with everything it imports. Also here:
  - `src/orchestrator/` — Worktree lifecycle. `workspace/` is the backend
    seam (`git-worktree`, `borrowed`, and `cow-clone` for forks that keep
    uncommitted work): materialise and dispose go through it, and lifecycle
    code asks `workspaceCapabilities(task)` rather than testing `task.kind`.
  - `src/i18n/` — the message catalogs and `t()`, shared by the TUI, the CLI
    and the web client.
  - `src/theme/` — opentui-free theme data: the JSON shape, bundled palettes,
    loader, installer and hex resolver that `rove api` and the bridge read.
    `src/theme/package/` is the theme-package contract (manifest validator,
    slot ids, directory loader) that the TUI and the web client both read.
    Resolving to drawable colors (opentui `RGBA`, no React) is
    `rove/src/tui/context/theme-core.ts`.
- `packages/rove-client/` — `@sma1lboy/rove-client`, the UI-free client-shared
  layer between `rove-core` and the TUI, bridge and browser clients. Not
  published: the CLI and web builds bundle it. Modules are imported as
  `@sma1lboy/rove-client/<path>.ts`:
  - `src/client/` — the remote Orchestrator client the TUI and bridge use to
    read and write sessions through the daemon.
  - `src/keys/` — the keybinding model: bindings table, chord matching,
    prefix dispatch, user overrides and the pure workspace gates. Free of
    opentui and React; the TUI and the web client both read it.
  - `src/settings/` — appearance choices (`appearance.ts`) and the
    settings-dialog row model (`model.ts`), shared by the TUI, the bridge and
    the web client.
  - `src/assets/` — bundled binary assets (the notification chime).
  - `src/sidebar/` — sidebar view helpers (PR chips, row labels, project
    grouping) shared by the TUI and the bridge.
  - `src/tabs/` — terminal-tab persistence (`terminal-tabs-persist.ts`).
- `packages/rove-api/` — `@sma1lboy/rove-api`, the UI-free CLI API layer
  between `rove-client` and the CLI, bridge and chat connectors. Not published:
  the CLI build bundles it. Modules are imported as
  `@sma1lboy/rove-api/<path>.ts`:
  - `src/cli/api/` — `rove api` layered into `verbs/` (definitions, flags,
    schema), `handlers/` (verb handlers), `add/` (session creation), `tabs/`
    (PTY/tab delivery & inspection), `review/` (landing/review helpers), and
    `runtime/` (invocation & dispatch).
  - `src/cli/` — `api-cmd.ts`, `hook-cmd.ts`, `self-relaunch.ts` and
    `subcommands.ts`.
- `packages/rove-daemon/` — Unix-socket daemon protocol/server, standalone
  PTY Host implementation, and the mod core
  (`src/mods/`: manifest, registry, event derivation, daemon-side host —
  see [docs/design/mods.md](./design/mods.md)). `src/daemon/` is layered into
  `contracts/`, `runtime/`, `handlers/`, `pty/`, `stores/`, `activity/`,
  `automations/`, `pr/`, `quota/`, `tasks/`, `worktree/`, and `infra/`. `src/client/`
  is the socket client, `src/gateway/` the model-provider proxy and `src/mcp/`
  the daemon's MCP server.
- `packages/rove-harness/` — the `/harness` capture page and its PTY sidecar (see docs/HARNESS.md).
  **Frozen (2026-07-25):** no new features. It survives because its `/harness`
  route is the only sanctioned visual ground truth for OpenTUI work, not
  because the SPA is a product surface. Every extra GUI consumer is another
  lifetime the daemon has to refcount, which is where the orphan/OOM
  incidents came from. Fix bugs and keep `/harness` working; take new
  surface work to the TUI.
- `packages/rove-bridge/` — the WebSocket bridge between the daemon and the
  browser and phone clients (`rove --web`), layered into `auth/`, `transport/`,
  `feeds/`, `ops/` (`bots/`, `files/`, `git/`, `machines/`, `session/`,
  `settings/`, `tasks/`, `theme/`, `voice/`), and `theme/` with process
  entrypoints at `src/`.
- `packages/rove-web/` — the browser client the bridge serves, organised into
  feature and layer subdirectories under `src/` (`shell/`, `rail/`, `terminal/`
  layered into `xterm/`, `ghostty/`, `composer/`, and `desktop/`,
  `transcript/`, `diff/`, `settings/`, `bots/`, `new-session/`, `browser/`,
  `panels/`, `inbox/`, `routines/`, `review/`, `kanban/`, `relay/`, `split/`,
  `usage/`, `artifacts/`, `connectors/`, `machines/`, `mods/`, `sessions/`,
  `desktop/`, `keys/`, `lib/`, alongside `cards/`, `ghostty/`, `voice/`,
  `widgets/`, `i18n/`, `theme-package/`). `ui/` holds the components and class
  strings that need rove-web itself, grouped by use into `controls/`, `chat/`,
  `rail/`, `shell/`, `status/`, `phone/`, `review/`, `brand/`, `pages/` and
  `widgets/`; generic components come straight from `rove-ui`. `gallery/` and
  `demo/` show them without a bridge.
- `packages/rove-ui/` — Rove UI: the generic components (one file each in
  `src/`) the web client imports and other projects install with the shadcn CLI
  (`registry.json`). Imports nothing from `rove-web`. `src/` stays flat: the
  registry installs every file into one folder and they import each other as
  siblings (`./cn.ts`), so a subfolder here would break an install.
- `packages/rove-desktop/` — the desktop app: rove-web in its own Electron
  window against the local Rove (see [docs/DESKTOP.md](./DESKTOP.md)). `src/`
  holds the two entry files, `main.ts` and `preload.ts`; the rest is in
  `browser/` (the built-in browser, with `cookies/` for importing from another
  browser), `ghostty/` (the native terminal) and `shell/` (starting Rove, menu,
  setup, updates, logs, snapshots).
- `packages/rove-lark/` — the Lark / Feishu chat connector, bundled into the CLI.
- `packages/rove-weixin/` — the WeChat chat connector, bundled into the CLI.
- `packages/rove-mod-sdk/` — the typed mod SDK, published as
  `@sma1lboy/rove-mod-sdk`.
- `packages/rove-pty-win32/` — an empty package that installs `node-pty` on
  Windows only.
- `packages/rove-android/`, `packages/rove-ios/` — the native phone apps.
- `packages/rove-landing/` — the rove.run landing page.
- `packages/rove-relay/` — the hosted end-to-end encrypted relay at `relay.sma1lboy.me`: relay-kit's Cloudflare Worker (vendored, MIT) with per-IP, per-pairing and daily byte limits. `bun run deploy` there ships it with `rove-web`'s loader page.
- `packages/rove-preview/` — static files that give each local preview opened over the relay an address of its own ([ADR 0035](adr/0035-relay-previews-on-their-own-address.md)).
- `packages/promo-kit/` — the team's promo asset site.
- `packages/branding/` — Remotion assets and checked-in replay rendering.
- `packages/rove-docs/` — public docs site (Fumadocs on Next.js, static
  export). Content is synced from `docs/` by `packages/rove-docs/scripts/sync-docs.mjs`
  (frontmatter injection + link rewriting); edit the source in `docs/`,
  never the generated copies.
- `packages/rove-ui-docs/` — Rove UI's site for `ui.rove.run` (Fumadocs on Next.js, static export). `packages/rove-ui-docs/scripts/gen.ts` writes one page per component from `packages/rove-ui/registry.json`, the stylesheet from the two theme items, and the shadcn registry into `public/r`. Deployed by the Release Rove UI workflow (`docs/RELEASING.md`).
- `vendor/opentui/` — git submodule tracking Rove's maintained OpenTUI fork (`Sma1lboy/opentui-rove`, branch `rove`). Its `core` and `react` packages join the Bun workspace as `@opentui/core` and `@opentui/react` and are bundled into `@sma1lboy/rove`'s `dist/cli/` at build time; native libraries ship as platform `optionalDependencies` (`@sma1lboy/opentui-rove-*`, with upstream `@opentui/core-*` on uncovered platforms; covered platforms ship no stock library, and `ROVE_STOCK_OPENTUI=1` uses one only if installed separately). `bun run setup` initializes the submodule and installs dependencies in a fresh worktree; this repo ships no `.rove/init.sh`.
- `vendor/relay-kit/` — git submodule tracking Rove's fork of relay-kit (`Sma1lboy/relay-kit`, branch `rove`, MIT). Its `agent`, `client` and `core` packages join the Bun workspace as `@hsinsekai-nanami/*` and are bundled from source. `bun run setup` checks out both submodules.
- Official mods live in the separate
  [Sma1lboy/rove-mods](https://github.com/Sma1lboy/rove-mods) repo
  (`rove mod install Sma1lboy/rove-mods/<name>`). New mods use
  `rove-mod.toml` and `@sma1lboy/rove-mod-sdk`.

## 3. Launch and lifetime

Plain `rove` starts `src/tui/index.tsx`, which dynamically loads the React
Workspace Host. Startup has one behavior; there is no launch-mode parser or
environment switch.

The Workspace Host connects as a daemon GUI client and attaches to hosted PTY
sessions. On exit it detaches local consumers. It does not kill children.

The Daemon is refcounted by attached GUI clients. A daemon
idle exit leaves the PTY Host untouched. The PTY Host idle-exits only when it
owns zero live sessions.

The standalone host periodically freezes bounded terminal rings plus launch
metadata. After a host restart or reboot, it restores dead session records;
the first attachment replays the last snapshot and respawns the recorded
command. This recovery is distinct from a still-live child surviving a TUI or
daemon restart. Explicit close/delete/reset operations remove their frozen
records.

Tmux is not a session backend. The CLI retains one quarantined compatibility
seam solely for upgrades from pre-v0.8: `rove doctor` reports processes still
owned by the retired `tmux -L rove` server, and `rove reset` terminates those
pane process groups before stopping that server.

## 4. Hosted session addressing

Each standalone-host Terminal Tab uses `<taskId>::<tabId>`. The initial engine tab is
deterministically `<taskId>::tab-1`; API liveness, delivery, and teardown use
the same address.

`packages/rove-core/src/engine/session/session-launch.ts` is the canonical launch builder. It owns shell
quoting, repository init scripts, engine argv/protocol, resume context, and
first-prompt priority. Both the Workspace Host and headless API automation call
it.

`rove api send` and prompted `add` (single or `--count` parallel):

1. ensure the Worktree;
2. ensure the PTY Host;
3. reuse an alive canonical engine session, or open `tab-1` once;
4. deliver the prompt and detach the short-lived client.

The PTY Host's key-level `pty.open` idempotence prevents concurrent callers
from creating duplicate children. Capped CLI launches read the opaque
`admissionToken` from `pty.list`, count running or pending engines, and call
`pty.openChecked`. The host compares that inventory token and opens synchronously;
if another caller changed the inventory, the CLI recounts. Older hosts without
this capability refuse capped launches rather than opening without admission.

## 5. Ownership boundaries

- Engine adapters own identity, launch commands, capabilities, models,
  history, completion markers, and telemetry normalization.
- The Orchestrator owns Task metadata and git Worktree mutations, not engine
  children.
- The Daemon is the Task-index writer and channel publisher, not the terminal
  process owner.
- The PTY Host owns child lifetime and buffered terminal bytes, not Task
  metadata.
- The `/harness` PTY sidecar owns only the capture page's terminal child; it does
  not attach to or replace standalone-host sessions.
- React components render and wire events; reusable policy/state belongs in
  framework-free `src/tui/**` modules.
- Core code (`src/**` outside `tui/`, `tui-react/`, `bundled-mods/` and the
  `cli/*.ts` entry files) never imports `src/tui*`, so it can split into its own
  package (`test/architecture/core-off-tui.test.ts`).
- Clients (`rove-web`, `rove-bridge`, `rove-lark`, `rove-weixin`) never import
  `@sma1lboy/rove/src/tui*` (`test/architecture/clients-off-tui.test.ts`).
- Clients reach Rove's code only through `@sma1lboy/rove-core`, `-client` and
  `-api`, never `@sma1lboy/rove/src/…`
  (`test/architecture/no-rove-src-deep-imports.test.ts`, zero exceptions).
- Browser-imported modules under `rove-web/src/**` and their transitive runtime
  closure in `@sma1lboy/rove-core` / `@sma1lboy/rove-client` never import
  `node:*` or Node builtins (`test/architecture/web-off-node.test.ts`).
- Package layering: `rove-daemon` ← `rove-core` ← `rove-client` ← `rove-api` ←
  `rove` (CLI, TUI) and the clients. `rove-core` imports nothing from
  `@sma1lboy/rove` (except `package.json`, which carries the product version) or
  `@sma1lboy/rove-client`; `rove-client` imports nothing from `@sma1lboy/rove`;
  `rove-api` imports nothing from `@sma1lboy/rove` except `package.json`
  (`test/architecture/core-off-tui.test.ts`).
- A package reaches another only through its package name, never a relative
  `../other-package/` path (`test/architecture/no-relative-package-crossing.test.ts`,
  shrink-only list of older offenders).
- Directory density: layered roots stay at their shrink-only direct-file caps
  and other `packages/*/src/**` directories cap at 25 direct source files
  (`test/architecture/dir-density.test.ts`, shrink-only list of older dense
  directories) so code stays filed by domain and new sessions find files fast.
- Zero static runtime import cycles across `packages/*/src`
  (`test/architecture/no-static-cycles.test.ts`); break cycles by extracting
  shared types or pure helpers into a leaf module (or using `import type`).

## 6. State

- Task index: `<ROVE_HOME>/.rove/tasks.json` (the pre-rename state directory's `tasks.json`, `pre-rename-runtime.ts`, is copied additively when the new daemon starts, after the old writer stops)
- Runtime: `<ROVE_HOME>/.rove/{daemon,pty}.{sock,pid,log}` + `client.log`. A socket is the ADDRESS of a live process, so a pre-rename runtime path is still used while the process holding it is alive (`packages/rove-daemon/src/daemon/infra/paths.ts`) — otherwise an upgrade would orphan every engine tab the running PTY host owns.
- UI/settings state: `<ROVE_HOME>/.config/rove/state.json`, fixed under the
  home directory (no `XDG_CONFIG_HOME` or platform config directory); the
  pre-rename config directory's `state.json` is copied without overwrite
- Unsent TUI text: `drafts.json` beside `state.json`, mode 0600
  (`packages/rove/src/state/drafts.ts`). It is not in `state.json` because the
  daemon publishes that file to every client
- Daemon socket/pid/log: derived from `ROVE_HOME_DIR`, falling back to the user's home
- PTY Host socket/pid/log plus bounded `pty-sessions/` recovery snapshots and
  `pty-exits.json` abnormal-exit tails: derived independently from the same home
- Engine conversation history: engine-owned locations such as
  `~/.claude/projects/**`
- Mods: registry `<ROVE_HOME>/.rove/mods.json` (written under
  a lock by the CLI, TUIs and the bridge; daemon-watched); per-mod
  checkout/config/state/log under
  `<ROVE_HOME>/.rove/mods/<id>/`. `builtin-mods.json` and each mod's
  `config/.env` are written under a lock of their own the same way. Mod paths resolve only there: the
  daemon's start MOVES a pre-rename install across
  (`state/layout-migration.ts`), and until that move succeeds the old tree is
  not read. Commands receive `ROVE_MOD_*` variables.

Never treat browser storage as authoritative for local product state.

### Worktree status collection

The daemon collects at most four worktree status runs concurrently. Due paths join
an insertion-ordered queue; later ticks refresh queued demand without moving it to
the back. A path that finishes and becomes due again joins behind waiting paths,
so continuously active tasks cannot starve the rest of the fleet. Completion starts
waiting work without waiting for the next two-second tick.

On macOS, when the first `git` on `PATH` is the `/usr/bin/git` xcrun shim, the
status runners and PR runner call the git `xcrun --find git` names, resolved once
per daemon; the shim costs about twice the CPU of the call it forwards. A git the
user put earlier on `PATH` is used as is.

Per-path timeouts, hard backoff, quiet fingerprints and active-engine cadence still
apply. A path whose fingerprint (index, HEAD, refs, top-level entries) has not moved
reruns `git status` only when its quiet interval ends; the interval starts at 60 s and
doubles with each unchanged result up to 10 min. Archived sessions are not
tracked unless a live session shares the path. A path with no fingerprint (not a git
checkout) follows the same interval. A task with a recorded base ref fingerprints only
that ref, not every default base candidate, and `resolveGitDirs` reuses its last answer
while the `.git` entry's inode, mtime and size hold. A worktree with a working engine reruns at most
every 5 s, and once more right after the engine goes idle. So a change appears within
one 2 s tick when it moves the fingerprint, within 5 s while an engine works, and
within 10 min for an edit to an already-tracked file made outside any session. A timed-out run retains its global slot until its runner settles, preventing
an uncooperative runner from allowing extra concurrent work. Subscriber absence
pauses new starts. Pruning drops queued demand and ignores old in-flight results,
including when a path is removed and re-added. Stop clears the queue, aborts running
reads and prevents delayed publications. Results arriving within a 10 ms window
share one full-map publication; unchanged counts still publish nothing.

## 7. Reference projects

`refs/` is gitignored and read-only study material. Consult the relevant
project before changing a boundary it demonstrates:

- `agent-deck` — multi-session/task ergonomics
- `opcode`, `codexui` — coding-agent UI patterns
- `codex` — Codex CLI protocols and history
- `claude-code` — interactive engine behavior
- `ccstatusline` — terminal status presentation
- `warp` — terminal interaction and layout patterns

Reference code informs decisions but is never edited or copied wholesale.

Clone them before development:

```bash
mkdir -p refs && cd refs
ln -s /Users/jacksonc/i/agent-deck agent-deck   # if you have it locally
git clone --depth 1 https://github.com/winfunc/opcode.git
git clone --depth 1 https://github.com/tanbiralam/claude-code.git
git clone --depth 1 https://github.com/sirmalloc/ccstatusline.git
git clone --depth 1 https://github.com/openai/codex.git
git clone --depth 1 https://github.com/friuns2/codexui.git
git clone --depth 1 https://github.com/warpdotdev/warp.git
# conductor is image-only — see docs/DESIGN.md §1
```
