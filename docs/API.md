# rove api

`rove api` is Rove's JSON-first CLI for scripts and agents. Each call connects to (or starts) the daemon, prints one JSON object to stdout, and exits. Verbs marked *offline* skip the daemon.

Run `rove api schema` (or `rove api schema --verb <name>`) for the live machine-readable spec, and `rove skill install` to teach an agent this surface. For non-API commands, see [CLI reference](./CLI.md).

## One contract, three transports

Every verb shares one contract (names, flags, results, error codes) across three transports:

| Transport | Call | Answer |
|---|---|---|
| CLI | `rove api <verb> --flag value` | Result JSON on stdout (`--envelope` wraps it) |
| Daemon socket | `api.invoke` `{ "verb", "params" }` | `{ apiVersion, ok, result\|error }` |
| Bridge WebSocket | `api.invoke` `{ "verb", "params" }` | `result` or `error` object |

`params` use flag names (`"task-id"`, not `taskId`) typed per `schema --verb`. Over socket or bridge: paths must be absolute, stdin (`--prompt-file -`) is unavailable, and streaming verbs (`watch`, `pane-graphics`) return `CLI_ONLY_VERB`.

## Run a verb on another machine

Pass `--machine <alias>` (or `"machine"` over socket/bridge) to run a verb on a registered machine ([Machines](MACHINES.md)).

- `--machine local` targets this machine; `--machine auto` picks the lowest-load eligible machine (prefers one holding `--repo` unless `--clone` is set).
- Calling a verb with a remote `--task-id` routes to that machine automatically.
- `add --machine <alias>` keeps the agent local and places only its workspace there (`--workspace-on`), unless `--engine-there` is set.
- Paths on the remote side must be absolute there; `--prompt-file` is read locally and sent as `--prompt`; `--repo` matches by repo id (`--allow-fork` accepts forks, `--clone` clones missing repos).

## Socket limits and recovery

Daemon and PTY-host frames are newline-delimited JSON capped at **8 MiB UTF-8 per frame** and **8 MiB per-reader outbound queue**. Oversized frames close the connection without a parse-error reply. Outstanding RPCs reject on disconnect without automatic retry; PTY disconnection leaves hosted sessions running.

## The orchestration loop

```bash
# 1. Fan out isolated attempts
rove api add --repo "$PWD" --agents claude:2,codex:2,copilot:1 \
  --prompt "Try independent approaches to simplify the auth flow."

# 2. Observe without attaching
rove api read-output --task-id <id>
rove api read-output --task-id <id> --tab tab-3

# 3. Compare and land the winner
rove api collect --group <groupId>
rove api land --task-id <id>
```

Workers spawned from a Rove session record the calling tab as `dispatcher`: a bare `rove api send --prompt "..."` replies to it, or `report` pastes a `[ROVE REPORT]` line there.

## Output + exit-code contract

- **Success:** single JSON object on stdout, exit `0` (`--pretty` indents, `--envelope` wraps).
- **Error:** `{ "error": { "message", "code", "hint"?, "nextCommandArgs"? } }` on stderr. Match on `code`, never `message`.
- **Exit codes:** `0` success · `1` runtime/RPC error · `2` usage or flag error · `3` partial parallel round (`PARTIAL_FANOUT`) or `should-run` / `send --if-runnable` skip (payload still on stdout).
- `rove api <verb> --help` prints verb usage and exits `0`.
- Flag syntax: `--key value` or `--key=value`, bare booleans (`--force`) or explicit (`--pinned=false`). `spawn-task` aliases `add`.
- Engines are chosen by `--command` (engine id from `engine-list` or a raw command line; see [Engines](./ENGINES.md#engine-presets-and-protocols)).
- Removed verbs (`fan-out`, `set-*`, `rename`, `pin`, `issue-set-status`, `routine-set-enabled`) return `UNKNOWN_VERB` with their replacement in `nextCommandArgs`.

### Codes the CLI itself raises

| Code | Raised when |
|---|---|
| `MISSING_VERB` | `rove api` called with no verb |
| `BAD_VERB` | Unknown verb or `schema` target |
| `UNKNOWN_VERB` | Removed verb (`nextCommandArgs` gives replacement) |
| `MISSING_FLAG` | Required flag omitted |
| `BAD_FLAG` | Unknown, invalid, or unparseable flag |
| `BAD_TAB` | Invalid `--tab` (or `send --tab new`) |
| `BAD_DAEMON` | Daemon unreachable or failed to start |
| `DAEMON_VERSION_SKEW` | Daemon build lacks this verb |
| `DAEMON_UNREACHABLE` | Daemon socket refused connection (safe to retry) |
| `CLI_ONLY_VERB` | Streaming verb called over socket or bridge |
| `UNKNOWN_MACHINE` | `--machine` names no registered machine |
| `MACHINE_UNREACHABLE` | Remote machine unreachable over SSH |
| `NO_REMOTE_CHECKOUT` | Remote machine has no checkout (pass `--clone`) |
| `FORK_MATCH` | Remote checkout is a fork (pass `--allow-fork`) |
| `NO_LOCAL_CHECKOUT` | Local repo id missing (pass `--clone` or path) |
| `CLONE_FAILED` | `add --clone` failed during `git clone` |
| `UNPUSHED_BASE` | `--base-branch` commits missing on remote |
| `INBOUND_DENIED` | Remote machine inbound policy refused verb |
| `PUSH_FAILED` | Branch push failed during `publish` or `land` |
| `MACHINE_VERSION_SKEW` | Remote Rove predates forwarded verbs |
| `MISSING_TARGET` | No `--task-id`, calling session, or active task |
| `NO_REPLY_ADDRESS` | Bare `send` with no recorded `dispatcher` |
| `NOT_RATE_LIMITED` | `resume-quota` on non-rate-limited task |
| `MISSING_TEXT` | `row-token` without `--text` or `--clear` |
| `TASK_NOT_FOUND` | Named task id not found |
| `TAB_NOT_FOUND` | Named `--tab` missing or dead |
| `TAB_COLLISION` | Newly allocated tab id already running |
| `FILE_NOT_FOUND` | `tab-new --kind editor --file` missing |
| `NO_EDITOR` | No configured or installed TTY editor found |
| `PANE_NOT_FOUND` | Plugin pane not found on enabled plugins |
| `TAB_NOT_SPLITTABLE` | `tab-split` on a non-terminal tab |
| `LAST_LEAF` | `tab-split --action close` on sole pane |
| `RESET_ENGINE` | `tab-split --action reset` on engine pane |
| `TAB_NOT_REVIVABLE` | `tab-revive` on preview or viewport tab |
| `RUN_NOT_FOUND` | `routine-respond --run` id unknown or pruned |
| `RESPONSE_TOO_LARGE` | Summary or response exceeds 32,000 characters |
| `DELIVERY_NOT_FOUND` | Delivery id unknown or pruned |
| `GATE_NOT_FOUND` | Named gate id not found |
| `GATE_NOT_OPEN` | Gate already answered or withdrawn |
| `BAD_OPTION` | `gate-answer --option` not in gate options |
| `NO_ENGINE_TAB` | Task has live tabs, none is an engine |
| `NOT_A_REPO` | `--repo` invalid or non-repo with git-only flag |
| `NOT_A_GIT_REPO` | Target path or extra repo is not a git repo |
| `REPO_DUPLICATE` | Same repo root listed twice in `add` |
| `TOO_MANY_REPOS` | More than 8 repos passed to `add` |
| `REMOTE_EXTRA_UNSUPPORTED` | Multi-repo `add` includes a remote project |
| `INVALID_BRANCH` | `--branch` failed `git check-ref-format` |
| `REPO_UNRESOLVABLE` | Repository path gone or unreadable |
| `NO_WORKTREE` | Task has no materialized worktree |
| `BASE_CHECKOUT` | Target is the repo's primary checkout |
| `CALLER_WORKTREE` | `delete` / `remove-worktree` run inside target |
| `HISTORY_REQUIRED` | `--source history` on engine without history reader |
| `HISTORY_UNREADABLE` | Engine history file could not be parsed |
| `CURSOR_INVALID` | Malformed `--cursor` token |
| `CURSOR_TASK_MISMATCH` | Cursor belongs to a different task |
| `SOURCE_CHANGED` | Cursor source, session, or tab changed |
| `TAB_RESTORED` | Frozen tab requires `--respawn` |
| `NO_CONVERSATION` | Source tab holds no conversation yet |
| `TAB_ALIVE` | `send --replace` on a still-running engine |
| `NO_TRANSCRIPT` | Source engine keeps no readable transcript |
| `ENGINE_NOT_RUNNING` | Tab dropped to shell (no live engine) |
| `AWAITING_PERMISSION` | Target tab is showing a permission/question menu |
| `ENGINE_PROBE_FAILED` | Process probe failed or timed out |
| `DISPATCHER_UNREACHABLE` | Dispatcher tab and task have no live engine |
| `NOT_DELIVERED` | Task created but prompt never reached engine |
| `EMPTY_SUCCESS_REPORT` | Success report with 0 commits (pass `--allow-empty`) |
| `SESSION_FAILED` | Engine session failed to start or write |
| `ENGINE_LIMIT` | Launch would exceed `engine.maxLiveSessions` |
| `ENGINE_ADMISSION_UNAVAILABLE` | PTY host predates atomic session admission |
| `ENGINE_ADMISSION_BUSY` | Admission race; retry returned command |
| `BAD_EFFORT` | Effort level unsupported by engine |
| `BAD_MODEL` | Engine declares no model flag |
| `CONFLICTING_FLAGS` | Mutually exclusive flags passed together |
| `EMPTY_SESSION` | `add` without prompt, `--start`, or `--worktree-only` |
| `REPO_HAS_NO_COMMITS` | Worktree/fork requested on unborn repo |
| `SAME_PROJECT` | `update --project` names current project |
| `CHILD_NOT_MOVABLE` | `update --project` on a child task |
| `REMOTE_MOVE_UNSUPPORTED` | `update --project` across remote machine |
| `HOME_NOT_A_PROJECT` | Home directory passed as `--repo` or `--project` |
| `NOT_A_LINKED_REPO` | `--isolate-in` is not a top-level git symlink |
| `REMOTE_PARENT_UNSUPPORTED` | Nesting across remote projects |
| `PARENT_NOT_FOUND` | `--parent` id not found on this machine |
| `PARENT_IS_SELF` | `--parent` names the task itself |
| `PARENT_CYCLE` | `--parent` names a descendant task |
| `PARENT_IN_GROUP` | `update --group` parent is inside that group |
| `TASK_NOT_MOVABLE` | Cannot reparent or move a routine session |
| `TIER_UNAVAILABLE` | Auto-routing tier missing or engine unready |
| `PARTIAL_FANOUT` | Parallel round had at least one failure (exit 3) |
| `SKIPPED` | `should-run` or `send --if-runnable` skipped (exit 3) |
| `UNSUPPORTED` | `interrupt` on engine without interrupt sequence |
| `WATCH_TIMEOUT` | `watch` hit `--timeout` before matching |
| `DAEMON_GONE` | Daemon exited mid-`watch` |
| `GITHUB_SIGNED_OUT` | `gh` has no github.com login on target |
| `GITHUB_GH_MISSING` | `gh` CLI not installed on target |
| `GITHUB_LOGIN_FAILED` | GitHub device flow or token login failed |
| `GITHUB_LOGIN_CANCELLED` | Pending `github-login` cancelled |
| `GITHUB_LOGOUT_FAILED` | `gh auth logout` failed |
| `GITHUB_SYNC_FORWARDED` | `github-sync` refused from remote hub |
| `GITHUB_APPLY_FORWARDED_ONLY` | `github-apply` called directly |
| `MACHINE_UPDATE_FAILED` | Remote `rove update` or restart failed |
| `MACHINE_UPDATE_FORWARDED` | `machine-update` refused from remote hub |
| `DESKTOP_UNAVAILABLE` | `rove-desktop` browser IPC socket unavailable |
| `BROWSER_ERROR` | Desktop browser IPC or CDP command failed |
| `BROWSER_TIMEOUT` | Desktop browser command exceeded `--timeout` |
| `TERMINAL_NOT_FOUND` | `theme-import` found no readable terminal config |
| `THEME_EXISTS` | User theme already exists (pass `--force`) |
| `BAD_THEME` | Theme name or schema invalid |

`DELIVER_FAILED` and `CREATE_FAILED` appear inside `PARTIAL_FANOUT` payloads under `failures[].error.code`.

## discover

- `schema [--verb NAME] [--group GROUP] [--all]` *(offline)*: returns compact API index by default, full verb/group spec with flags, and `apiVersion`.
- `engine-list [--status]` *(offline)*: lists launchable engines (built-ins, contrib on `PATH`, custom presets, plugin engines) with raw `command`, `protocol`, and suggested `models`. `--status` adds `installed`, `ready`, and `version`. Returns `{ engines }`.
- `repo-match (--origin URL | --root SHA | --path DIR) [--allow-fork]`: resolves a local checkout by origin, root commit, or directory. Returns `{ repo, fork?, folder?, checkouts, searched }`.
- `repo-list`: lists local repos grouped by id (`host/owner/name` or `root:<sha>`). Returns `{ repos: [{ id, primary, checkouts }] }`.

## read

- `list [--repo PATH] [--status S1,S2] [--activity A1,A2] [--archived] [--fields F1,F2]`: lists sessions across local and reachable machines (8s timeout per machine; misses appear in `unreachableMachines`) plus `activeTaskId`. Filters AND together; comma lists OR. Multi-repo sessions carry `.repoCount`. `--archived` shows only archived sessions; `--fields` projects keys.
- `get-task --task-id ID`: returns metadata, `.running`, `.tabs[]` (`id`, `kind`, `title`, `vendor`, `liveVendor`, `lastTitle`, `autoTitle`, `sessionId`, `alive`, `engineAlive`, `liveTitle`, `exit`, `unregistered`), `.task.dispatcher`, `.task.command`, `.task.prompt`, `.task.baseRef`, `.task.prStatus` (`checkState`: `none|pending|passing|failing|unknown`), and `runnability`. **Never treat `alive: null` or `engineAlive: null` as `false`** (`null` means the probe could not look).
- `collect [--task-ids a,b,c] [--group GROUPID] [--repo PATH]`: read-only health snapshot for a round or repo. Returns per-task `.running` (`true`/`false`/`null`; never treat `null` as `false`), `.activity` (`{ state, at, forMs, detail?, source? }`), `.tabs[]` (with `.exit` and `tail` on dead tabs, `layer`: `"pty"|"engine"`), `.changes`, `.base` (`ahead` vs recorded `baseRef` + diffstat), `runnability`, and `repos[]` for multi-repo sessions. Unresolvable task repos return in `unresolvableRepos`.
- `context --repo PATH [--limit N] [--text]`: coordinator orientation read combining tasks by derived `group` (sorted by `rank`), unhandled `attention`, and newest 15 `notes`. `--limit` defaults to `20`; `--text` returns compact `{ text }`.

| `group` | Meaning | Action |
|---|---|---|
| `waiting-on-you` | Permission prompt, unscheduled quota wall, settled error, dead empty tab, failed delete | Answer it |
| `landing` | PR open and approved | Merge it |
| `ready-for-review` | Report filed or turn finished | Review diff |
| `working` | Engine active or quota resume scheduled | Wait |
| `idle` | Checked; at rest | None |
| `unknown` | Could not read state | Inspect (`get-task`, `read-output`) |

- `digest --repo PATH [--since-days N]`: summarizes touched tasks and routine outcomes in the window (default 7 days).
- `agent-turns [--task-id ID] [--repo PATH] [--since-days N] [--limit N]`: per-turn telemetry (Claude and Codex) newest first plus `totals` (default 7 days, 200 rows).
- `pty-list` *(offline)*: lists hosted PTY sessions (`sessions: []` = idle host; `sessions: null` = host unreachable, never treat as idle).
- `read-output [--task-id ID] [--tab TAB] [--source auto|history|terminal] [--cursor C] [--limit N]`: cursor-paged structured history (default 40, max 50) or terminal tail (default 40, max 200) with `fallbackReason`, forward `cursor`, `olderCursor`, and `engineError`. Pair with `watch` and `--cursor` to tail live sessions without attaching.
- `search --query TEXT [--repo PATH] [--limit N]`: case-insensitive search across conversation messages (default 20, max 100; max 3 per session). Returns `{ query, matches, skipped, truncated }`.
- `watch (--task-ids a,b,c | --group GROUPID) --until STATE[,STATE] [--timeout MS]`: blocks until a watched task enters any listed engine state (`idle`, `running`, `turn_complete`, `rate_limited`, `permission_needed`, `error`, `dead`) or PR state (`ci_pending`, `ci_passing`, `ci_failing`, `pr_conflicting`, `pr_merged`, `pr_closed`). Emits NDJSON transitions then final JSON (default timeout `300000` ms).
- `inspect [--task-id ID]` *(offline)*: full diagnostic dump (`daemon` activity + `contextUsage`, `sessions`, `sessionExits`, `tabs`). Run first when filing status or crash bugs.
- `ports (--task-id ID | --all)`: lists local TCP listeners owned by task checkouts (`{ taskId, ports }`; `ports: null` means scan failed).
- `viewers [--task-id ID]`: lists UIs currently showing a task (`surface`: `tui|web|phone`, `panel`, `panelOpen`, `narrow`, `local`).
- `worktree-files --task-id ID`: lists tracked and non-ignored untracked worktree-relative paths (`{ files }`).
- `worktree-file --task-id ID --path PATH`: returns base64 preview (`{ path, mime, size, base64 }`) for Markdown, HTML, SVG, PNG/JPEG/GIF/WebP, or PDF up to 5 MB.
- `worktree-diff --task-id ID`: lists changed files (`branch` vs `working`) with line counts (`{ base, files }`).
- `worktree-diff-file --task-id ID --path PATH --scope branch|working|task [--ignore-whitespace] [--base REF]`: returns diff hunks or file preview for one path (`--path .` with `--scope task` diffs everything).
- `worktree-refs --task-id ID`: lists local branches, remote branches, tags, and recent commits (`{ branches, remotes, tags, commits }`).
- `review-comments --task-id ID`: lists up to 50 unresolved GitHub PR review threads (`{ taskId, prNumber, threads, totalUnresolved, unavailable? }`).
- `deliveries --task-id ID [--limit N]`: lists newest 50 armed deliveries (`awaiting`, `reported`, `missing`, `skipped`, or routine `quiet`) with `report` or `missing` cause (`turn-complete`, `turn-failed`, `interrupted`, `session-end`, `engine-dead`, `rate-limited`, `transient-failure`, `stalled`).
- `should-run --task-id ID [--tab TAB]`: prints `{ run: true }` (exit `0`) or `{ run: false, reason, detail?, until?, gateIds? }` (exit `3`). Reasons in priority order: `task-missing`, `awaiting-owner`, `report-missing`, `quota`, `engine-error`, `engine-dead`, `awaiting-permission`, `busy`.

## create

- `add --repo PATH|REPO [--repo PATH|REPO …] [--clone] [--allow-fork] [--fork TASK_ID] [--workspace layerfs] [--workspace-on MACHINE] [--sandbox e2b] [--engine-there] [--parent ID | --no-parent] [--no-worktree [--handoff-from TAB] | --isolate-in LINK] [--title T] [--branch B] [--base-branch B] [--base-for REPO=REF …] [--worktree-name NAME] [--command CMD] [--model M] [--effort LEVEL] [--tier swift|standard|deep|auto] [--count N | --agents claude:2,codex:1] [--status S] [--pin] [--activate] [--no-dispatcher] [--require-report] [--expect-report] [--prompt TEXT | --prompt-file PATH | --start | --worktree-only]`: creates one or more sessions (alias `spawn-task`).

Must include one of `--prompt`, `--prompt-file`, `--start`, `--count`, `--agents`, or `--worktree-only` (bare `add` returns `EMPTY_SESSION`).

Key modes and flags:
- `--prompt` / `--prompt-file`: materializes worktree, starts engine, and delivers prompt (persisted as `.task.prompt`).
- `--start`: starts idle engine in `tab-1`; `--worktree-only`: cuts checkout with no engine or sidebar row until used.
- `--count N` / `--agents claude:2,codex:1`: parallel fan-out (max 10) sharing `groupId`.
- Multi-repo: repeat `--repo` (up to 8 local repos); `--base-for REPO=REF` sets per-repo bases.
- `--repo`: accepts local path, subdirectory, or repo id (`owner/name`, `host/owner/name`, URL; `--clone` clones to `~/.rove/repos/`).
- `--fork TASK_ID`: copy-on-write clone of an existing worktree including uncommitted work ([Worktrees](./WORKTREES.md#fork-a-task-with-its-uncommitted-work)).
- `--workspace-on MACHINE` / `--sandbox e2b` / `--workspace layerfs`: runs agent locally with workspace on SSH machine, shared E2B cloud sandbox ([Machines](./MACHINES.md#an-e2b-sandbox)), or Linux LayerFS Docker sandbox ([Worktrees](./WORKTREES.md#layerfs-tasks-experimental)).
- `--parent ID` / `--no-parent`: controls nesting (inside a verified Rove session, `add` nests under the caller's top-level task and cuts from its branch tip unless overridden; `--no-dispatcher` omits reply address).
- `--no-worktree`: shares parent's directory; add `--handoff-from tab-N` to pass an ~8 KB transcript handoff brief into the new engine.
- `--isolate-in LINK`: cuts worktree inside a top-level symlinked git repo.
- `--worktree-name NAME`: explicit worktree directory segment (refuses collisions with `WORKTREE_NAME_TAKEN`).
- `--tier swift|standard|deep|auto`: fills engine/model/effort from Auto routing (`auto` uses [`autoRouting.classifier`](./CONFIGURATION.md#the-tier-classifier)).
- `--require-report` / `--expect-report`: arms delivery reports (`deliveryId`).

## drive

- `send [--task-id ID] [--repo PATH] (--prompt TEXT | --prompt-file PATH) [--tab TAB] [--respawn] [--replace [--command CMD]] [--plain] [--allow-empty] [--expect-report] [--if-runnable] [--queue]`: pastes and submits a prompt unconditionally into a live engine tab.
  - **Target:** defaults to recorded `dispatcher` inside a Rove session (else active task outside one). `--repo PATH` starts a fresh session in that checkout (`newSession: true`). Archived tasks refuse with `TASK_ARCHIVED`; tabs at permission menus refuse with `AWAITING_PERMISSION`.
  - `--prompt-file PATH|-`: reads prompt without shell expansion.
  - `--plain`: skips `[ROVE PEER]` provenance header.
  - `--respawn`: revives a freeze-restored `--tab tab-N` before pasting.
  - `--replace [--command CMD]`: replaces a dead/exited `--tab tab-N` in place with a transcript handoff brief.
  - `--expect-report`: appends a `[ROVE]` report footer and returns `deliveryId`.
  - `--if-runnable`: atomically checks `should-run`; exits `3` with `{ skipped }` if blocked.
  - `--queue`: holds prompt in daemon memory until the current running turn ends (`queueId`, `position`).
  - `succeeded:` prompts from a managed task with 0 commits require `--allow-empty`.
  - Respects `engine.maxLiveSessions` when starting a new session (`ENGINE_LIMIT`).
  - Result fields: `engineReady`, `delivered`, `bytes`, `promptEcho` (`"confirmed"|"unconfirmed"`), `reason?`, `frozenTabs?`.
- `queue-list [--task-id ID]`: lists prompts held by `send --queue` (`{ items }`).
- `queue-edit --id q-N (--prompt TEXT | --prompt-file PATH)`: edits a queued prompt in place (`{ edited, item|reason }`).
- `queue-cancel --id q-N`: removes a queued prompt (`{ cancelled }`).
- `interrupt (--task-id ID [--tab TAB] | --task-ids a,b,c | --group GROUPID | --all)`: sends the engine's interrupt sequence to running tabs without closing the session.
- `resume-quota (--task-id ID | --all)`: resumes rate-limited sessions early and clears armed reset timers (`{ count, resumed, failures, results }`).
- `dispatch --task-id ID (--prompt TEXT | --prompt-file PATH) [--tab TAB]`: delivers into an already-hosted session without spawning one (`{ delivered, tabId?, reason?, clients? }`).
- `note --task-id ID --text TEXT`: appends a repo-level field note injected into future sessions.
- `note-list --repo PATH`: lists repo field notes newest first (`{ notes }`).
- `note-delete --repo PATH --id N`: deletes one field note (`{ deleted }`).
- `set-active [--task-id ID] [--none]`: sets or clears the shared active session across attached UIs.
- `gate-raise --task-id ID [--tab T] --question TEXT [--option KEY=LABEL]… [--recommend KEY] [--context TEXT]`: raises a decision gate in Inbox (`≤6` options, `g-N`).
- `gate-answer --gate g-N [--option KEY] [--text TEXT]`: persists answer and delivers it to the gate's tab (or holds as `undelivered` until next `send`/routine).
- `gate-withdraw --gate g-N`: closes an open or undelivered gate.
- `gates [--repo PATH] [--task-id ID] [--status open|answered|withdrawn|all]`: lists decision gates (default `open`).
- `pane-open [--task-id ID] [--tab TAB] [--command CMD] [--direction right|down] [--placement split|tab] [--title TEXT]`: asks attached TUIs to open a split or command tab (`reached: false` when headless).
- `pane-close [--task-id ID] --title TEXT [--tab TAB]`: closes matching non-engine panes (`reached: false` when headless).
- `pane-graphics [--task-id ID] --tab TAB [--image-id N]`: writes opaque terminal graphics bytes from stdin to attached TUIs (empty stdin allocates `imageId` and cell pixel dimensions).
- `tab-close --task-id ID --tab TAB`: closes one tab and its split PTYs (closing the last tab leaves the task open).
- `tab-new --task-id ID --kind shell|engine|editor|pane|viewport [--command CMD | --latest] [--type TEXT] [--own] [--file PATH] [--line N] [--pane PLUGIN.PANE] [--tab TAB] [--view-task ID]`: opens a shell/engine child (or own `tab-1` when empty/`--own`), editor tab, plugin pane, or viewport tab.
- `tab-split --task-id ID --tab TAB --action open|close|rename|reset [--leaf leaf-N] [--direction right|down] [--title TEXT] [--cols N --rows N]`: manages split shell panes headless (`{ ok, taskId, tabId, leaf, changed, split, clients }`).
- `tab-revive --task-id ID --tab TAB [--restart-exited]`: reopens a dead or frozen tab (resumes persisted `sessionId` when available; `--restart-exited` also relaunches exited engines sitting at a shell).
- `panel-show --view browser|files|diff [--url URL] [--path FILE] [--task-id ID]`: opens or remembers a web side-panel view (`{ shown, remembered, viewers, url? }`).
- `web <tab|nav|snap|batch|eval|fetch|handoff> [flags]` (socket form: `--action <subcmd>`): drives Rove Desktop's native side-panel browser offline over `~/.rove/desktop-browser.sock` (`ROVE_DESKTOP_BROWSER_SOCKET_PATH`):
  - `web tab list|new|close|focus|handoff [--id ID] [--url URL] [--owner human|agent]` (`--tab-action` in socket form)
  - `web nav (<url>|back|forward|reload) [--id ID] [--wait-until load|domcontentloaded|none]` (`--url` / `--go`)
  - `web snap [--id ID] [--interactive] [--root @eN] [--max-nodes N]`
  - `web eval <expr> [--id ID] [--await false]` (`--expr`)
  - `web batch <json> | --steps-file PATH [--id ID]` (`--steps`)
  - `web fetch <url> [--id ID] [--method GET] [--headers JSON] [--body TEXT]`
  - `web handoff [<id>] [--owner human|agent] [--reason TEXT]`
- `notify --title TEXT [--body TEXT] [--kind KIND] [--task-id ID] [--source TAG]`: shows a toast in attached UIs (`done`, `needs_input`, `error`, or neutral; `clients: 0` = headless).
- `prompt --title TEXT [--placeholder T] [--initial T] [--timeout MS]`: prompts an attached TUI for input (default `120000` ms, max `600000`; returns `reason: "no-gui"` headless).
- `row-token --task-id ID (--text LABEL | --clear) [--ttl SECONDS | --keep] [--key SLOT] [--tone info|success|warning|error|muted]`: sets or clears a ≤24-char badge on a session row (2 slots per writer; default TTL 60s; `--keep` persists; see [Plugin authoring](./PLUGIN-AUTHORING.md#task-row-tokens)).
- `engine-report --kind KIND [--task-id ID] [--engine ID] [--tab TAB] [--detail JSON]`: emits normalized engine events (`session-start`, `turn-start`, `turn-complete`, `turn-failed`, `turn-interrupted`, `awaiting-input`, `session-end`, `tool-pre/post/failed`, `pre/post-compact`, `subagent-start/stop`).
- `report --delivery ID --outcome done|partial|blocked|failed --summary TEXT [--evidence X]… [--next TEXT] [--allow-empty]` (or `--json PATH|-`): closes an armed delivery (`≤32,000` chars summary; `≤50` evidence items; `≤4,000` chars next). `--outcome done` on a `send` delivery checks for commits unless `--allow-empty`. Pastes a `[ROVE REPORT]` line to the sender/dispatcher tab.
- `attention-dismiss --delivery ID`: clears a `report_missing` Inbox item so future ticks can proceed.
- `batch [--ops JSON | --file PATH|-] [--concurrency N] [--sequential] [--stop-on-error]`: runs up to 100 verbs over one daemon session (concurrent by default, `--concurrency` default `8`, max `32`). Refuses nested `batch` and streaming verbs.

## edit

- `update [--task-id ID | --task-ids a,b,c | --group GROUPID] [--tab TAB] [--title T] [--branch B] [--parent ID|none] [--project PATH | --no-project] [--command CMD] [--model M] [--effort LEVEL] [--pinned true|false] [--kept true|false] [--connector ID|none] [--require-report on|off] [--auto-fix-ci on|off] [--status S] [--report-branch B] [--report-pr N] [--report-summary TEXT] [--progress TEXT]`: updates one or more session fields (defaults to calling session).
  - `--title` + `--tab`: renames a single tab.
  - `--parent ID|none` (supports `--group`): reparents session and moves its `dispatcher` reply address (`none` promotes to top level).
  - `--project PATH` / `--no-project`: regroups a top-level session without moving its files or PTYs.
  - `--command` / `--model` / `--effort`: takes effect on next session rebuild (changing engine clears model/effort pins).
  - `--kept`: marks parallel-round winner without archiving siblings.
  - `--connector ID|none`: marks chat-connector session (sorts workspace to bottom).
  - `--auto-fix-ci on|off`: unattended CI fix on failing PRs (max 1 per SHA, 3 total before Inbox alert).
  - `--status`: `backlog`, `in_progress`, `in_review`, `done`, `canceled`, `error`.
  - `--report-*` (requires `--status`): writes worker `.report` claim (separate from observed `.prStatus`).
  - `--progress TEXT`: passive ≤300-char status line shown in `context` (`''` clears).
- `pr-attach --url URL|N [--task-id ID]`: attaches a GitHub PR URL or number to a session (keeps newest 20).
- `todo [--task-id ID] [--add TEXT] [--check ID] [--uncheck ID] [--edit ID --text T] [--remove ID] [--notes TEXT | --clear-notes]`: reads or updates session checklist (`≤100` items, `≤500` chars) and notes (`≤20,000` chars).
- `theme-import [--list] [--terminal ghostty|kitty|alacritty|wezterm] [--name NAME] [--force] [--no-switch]` *(offline)*: imports a local terminal color scheme into `~/.rove/themes/` and switches to it unless `--no-switch` ([Themes](./themes.md)).

## issues

Daemon-owned backlog; requires the Kanban mod (`rove plugin install kanban`, else `MOD_NOT_INSTALLED`). Statuses: `open`, `doing`, `hold`, `done` ([Work tracking](./WORK-TRACKING.md)).

- `issue-list --repo PATH [--status S1,S2] [--search Q]`: lists filtered issues plus `nextId` and `skipped`.
- `issue-create --repo PATH --title T [--body TEXT]`: creates an issue.
- `issue-update --repo PATH --id N [--title T] [--body TEXT] [--task ID|none] [--status S]`: edits fields, links/unlinks a session, or changes status.
- `issue-delete --repo PATH --id N`: deletes only the issue record (linked sessions and worktrees stay untouched).

## workitems

Read-only GitHub issues via `gh`; requires the Issues mod (`rove plugin install issues`, else `MOD_NOT_INSTALLED`).

- `workitem-list --repo PATH [--state open|closed|all] [--limit N] [--search Q] [--assignee USER] [--author USER] [--label L]`: lists GitHub issues (`@me` supported).
- `workitem-start --repo PATH --number N [--vendor V] [--base-branch B]`: starts a session seeded with the issue title, body, and URL.

## routine

Scheduled and event-driven runs ([Routines](ROUTINES.md)). Enabled routines keep the daemon alive.

- `routine-list [--mode schedule|event|hybrid]`: lists routines, triggers, and next run times.
- `routine-create (--repo PATH | --no-repo) --name N (--prompt TEXT | --prompt-file PATH | --script CMD [--script-timeout SEC]) [--schedule CRON] [--event KIND[,KIND…]] [--event-branch GLOB] [--event-name NAME] [--event-action ACTION] [--vendor V] [--model M] [--effort LEVEL] [--base-branch B] [--precheck CMD] [--precheck-timeout SEC] [--grace MIN] [--persistent-session [--new-conversation]] [--disabled] [--target-task ID --target-tab TAB] [--notify] [--webhook]`: creates a routine (needs `--schedule`, `--event`, or `--webhook`). `--script` runs shell-only with no engine; `--persistent-session` reuses one standing session; `--target-task`/`--target-tab` delivers into an existing tab.
- `routine-update --id ID [...]`: updates any routine field (`--enabled true|false` pauses/resumes; empty string `''` clears optional pins/precheck/schedule/event/target).
- `routine-emit --event NAME [--kind ci_failed|pr_review_requested|issue_opened|webhook|local] [--repo PATH] [--id ID] [--action A] [--branch B] [--url URL] [--detail TEXT]`: triggers matching event-driven routines (`{ matched, fired }`).
- `routine-run-now --id ID`: triggers immediately, skipping precheck without shifting schedule.
- `routine-respond --run RUN_ID (--text T | --prompt-file PATH|-)`: stores a routine run response (`≤32,000` chars; prefer `report` for non-done outcomes or evidence).
- `routine-runs --id ID`: lists run history newest first with `deliveryId`, `deliveryStatus`, and `response`.
- `routine-delete --id ID`: deletes routine and history (existing sessions stay untouched).

## lifecycle

- `publish --task-id ID [--remote NAME]`: pushes branch (default `origin`) and opens or finds its GitHub PR (`{ branch, pushed, pr, prError? }`).
- `land --task-id ID [--dry-run] [--repo NAME] [--strategy merge|squash] [--delete-branch] [--remove-worktree=false]`: merges branch into base repo's current branch. **Removes the worktree by default** (keeps branch unless `--delete-branch`, which requires worktree removal). `--dry-run` checks eligibility and `ahead` without writing. Multi-repo tasks probe all repos first, stop at first conflict, and resume cleanly on re-run (`--repo NAME` targets one repo).
- `sync --task-id ID [--repo NAME]`: merges base branch into the session worktree (`{ baseRef, alreadyCurrent, repos? }`). Refuses dirty trees (`SYNC_WORKTREE_DIRTY`); leaves conflicts in place (`SYNC_CONFLICT`).
- `delete (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--delete-branch] [--delete-remote] [--cascade] [--wait]`: removes session and worktree asynchronously (`--wait` resolves to `removed`/`failed`/`pending`; `--force` required on dirty worktrees). **Branches stay by default:** `--delete-branch` deletes local branch (`-d`, or `-D` with `--force`); **`--delete-remote` permanently deletes the remote branch** (and closes open PRs). Both branch flags imply `--wait`. Children are promoted unless `--cascade` is passed.
- `archive (--task-id ID | --task-ids a,b,c | --group GROUPID) [--force] [--promote-children]` / `unarchive (--task-id ID | --task-ids a,b,c | --group GROUPID)`: hides/restores sessions and stops processes on archive while keeping worktrees and transcripts (`--force` stops busy engines; `--promote-children` archives only the parent).

## worktree

- `ensure-worktree --task-id ID`: materializes worktree without starting an engine (`{ worktreePath }`).
- `remove-worktree --task-id ID [--force]`: deletes worktree directory while keeping session row and branch (`--force` saves a salvage ref first).
- `checkpoint-list --task-id ID`: lists up to 100 file-only worktree checkpoints (`refs/rove/checkpoints/<workspaceTaskId>/<n>`).
- `checkpoint --task-id ID`: takes a file-only checkpoint now (`{ created, checkpoint, uncaptured? }`).
- `rewind --task-id ID --to N [--force]`: restores worktree files to checkpoint `N` (checkpoints current state first as `undo.n`; refuses busy sessions unless `--force`).
- `export-branch --task-id ID`: bundles and fetches a LayerFS sandbox branch into the host repo (`{ branch, commit }`).
- `worktree-usage [--task-id ID] [--idle-days N] [--merged]`: reports disk usage (`bytes`, `ignoredBytes`) for owned worktrees, largest first.
- `worktree-reclaim (--merged | --idle-days N) [--dry-run]`: removes clean idle/merged worktrees (never forces; skips busy/dirty/multi-repo/shared checkouts).
- `discover-adoptable --repo PATH`: lists untracked git worktrees (`{ worktrees, unreadable }`; excludes primary checkout).
- `adopt --repo PATH --worktree PATH [--branch B] [--command CMD] [--title T]`: imports an existing git worktree as a session.

## feedback

- `feedback --title T --body TEXT [--kind bug|idea|question]` *(offline)*: files a GitHub issue on Rove via `gh` (appends version/OS block; returns prefilled link if `gh` is unavailable).

## github

Per-machine GitHub authentication via `gh` (runs in the target machine's daemon):

- `github-status` *(group `read`)*: checks `git`, `gh`, signed-in `account`, `protocol`, `gitUsesGh`, `ssh`, and pending `login`.
- `github-login [--cancel]` *(group `edit`, class `credentials`)*: starts `gh auth login --web` device flow (`{ state, code, url }`) and syncs signed-out online machines on completion.
- `github-logout` *(group `edit`, class `credentials`)*: runs `gh auth logout` on this machine (affects all tools using `gh`).
- `github-sync --to ALIAS` *(group `edit`, class `credentials`)*: forwards this machine's `gh` token in memory to `ALIAS`.
- `github-apply --token TOKEN` *(internal, class `credentials`)*: receives forwarded token from `github-sync`; refused if called directly.
- `machine-update --to ALIAS` *(group `edit`)*: updates Rove on `ALIAS` to this machine's channel and restarts its daemon (`{ alias, from, to, changed }`).
