# Daemon — split rove into a daemon + thin TUI client

> Design doc. Historical. Tracks the original decision shape when the
> daemon was its own `roved` binary. As of KOB-136 the daemon was
> merged into the single `rove` binary as `rove daemon ...`, and the daemon
> code now lives in `packages/rove-daemon/`; this doc retains the original
> wording (e.g. `roved start`) since it documents the design at the time it
> was made. For current usage see
> [`CLI-DAEMON.md`](../CLI-DAEMON.md).
>
> Original Linear epic:
> [KOB-35](https://linear.app/codesfox/issue/KOB-35/daemon-split-roved-thin-tui-client-multi-attach-per-user).

---

## 1. Why

Today rove is one Bun process: TUI (Solid + opentui) + Orchestrator +
spawned `claude` subprocesses + worktree manager. Closing the TUI
(Ctrl+C, accidental terminal close, SSH drop) kills every running
`claude` subprocess. With 10+ in-flight chats this is brutal — even
with session-resume on disk you have to manually re-prompt every tab
to "continue".

Goal: TUI lifecycle is independent of engine lifecycle. Close the TUI,
chats keep streaming. Reopen the TUI, every chat is right where you
left it.

Secondary win: faster TUI iteration (hot-reload UI without nuking
active sessions), and multi-attach (two terminals, same daemon,
synchronised view).

---

## 2. Decisions (locked 2026-05-10)

| | Decision |
|---|---|
| Daemon scope | **Per-user** singleton — one `roved` owns every repo's tasks. Not per-repo. |
| Lifecycle | **Explicit** `roved start` / `roved stop` / `roved status`. No auto-spawn from TUI. Hard-cut: TUI errors out with `rove: no daemon (run \`roved start\`)` if the socket is missing. |
| Multi-attach | **Yes.** N TUIs can attach to one daemon. State (tasks, chat history) is broadcast to all attached clients. UI-local state (cursor, focus, composer draft) stays per-client. |
| Wire protocol | **JSON-lines over unix socket.** Custom `{type, id?, payload}` envelope. No LSP, no gRPC. Re-uses the pattern from the then-current `orchestrator/bridge/server.ts` (since removed) but bidirectional. |
| Attach-time sync | **Snapshot + tail.** Daemon sends task list + last N (50?) chat messages per task on attach. Older history loads lazily on scroll. No full-history replay. |

---

## 3. Architecture

```mermaid
flowchart TB
  subgraph daemon["roved (per-user singleton)"]
    orch[Orchestrator]
    idx[TaskIndexStore]
    wt[Worktree manager]
    bus[Event bus]
    sock["Unix socket\n~/.rove/daemon.sock"]
    orch --- idx
    orch --- wt
    orch --> bus
    bus --> sock
  end

  subgraph claudes["claude subprocesses (1 per task)"]
    c1[claude task A]
    c2[claude task B]
    cN[claude task N]
  end

  subgraph tuis["TUI clients (N)"]
    tui1["rove (terminal 1)"]
    tui2["rove (terminal 2)"]
  end

  orch --> c1
  orch --> c2
  orch --> cN

  sock <--> tui1
  sock <--> tui2
```

Closing `tui1` does not touch the daemon, the orchestrator, or any
`claude` subprocess.

---

## 4. State partition

| State | Owner | Why |
|---|---|---|
| Task list, status, pinned flags | daemon | Survives TUI close. |
| Chat history (per task) | daemon (on disk, `.rove/sessions/`) | Same as today — daemon just keeps reading/writing. |
| `claude` subprocess handles | daemon | The whole point. |
| Worktree paths, git HEADs | daemon | Same as today. |
| Bridge MCP server | daemon | Already a per-process socket; relocate inside `roved`. |
| Theme, keybindings, settings | TUI-local (read from disk) | Per-user/per-machine UI prefs, not shared state. |
| Active tab, cursor index, focused pane | TUI-local | Two clients should be able to look at different tasks. |
| Composer draft (typed-but-unsent text) | TUI-local | "What I'm typing" is mine, not shared. Sent message broadcasts. |
| Sidebar scroll position, expand/collapse | TUI-local | View state. |

Litmus test: *if I close terminal 1 and open terminal 2, should the
state survive?* Yes → daemon. No → TUI-local.

---

## 5. Wire protocol

Newline-delimited JSON. Requests and responses carry an `id` (a per-connection
counter, sent as a string); events carry no id and no sequence number. The
frame shapes and the full request and event vocabulary live in
`packages/rove-daemon/src/daemon/contracts/protocol.ts`; push events are the named
channels in `channels.ts`, plus `daemon.stopping` and the `pty.*` events.

---

## 6. Attach flow

```mermaid
sequenceDiagram
  participant TUI
  participant Daemon

  TUI->>Daemon: connect ~/.rove/daemon.sock
  TUI->>Daemon: request hello { protocolVersion, minProtocolVersion, roveVersion }
  Daemon-->>TUI: response hello { protocolVersion, roveVersion, invocation, dev, daemonPid, homeDir, tasks, ... }

  TUI->>Daemon: request subscribe { channels? }
  Daemon-->>TUI: event (last value of each populated channel)

  Note over TUI,Daemon: bidirectional from here on
```

Replaying the last values brings the task list, so there is no separate
`task.list` round trip. `hello` returns the list too unless the client sends
`tasks: false`, which Rove's own windows do; they also subscribe with
`taskPrompts: false` and read a prompt with `task.get` when they need it
([ADR 0006](../adr/0006-client-copy-of-daemon-state.md), 11b).

`hello` and `daemon.status` say which Rove the daemon runs from: `invocation`
is the command line that starts that same install, and `dev` is true for a
source checkout. The daemon writes its version and `invocation` to
`<home>/.rove/daemon.core` when it starts and leaves the file there when it
stops. Rove's own clients put their `roveVersion` on every `hello` and
`daemon.stop`; a client that sends none is older than this field or not Rove
([ADR 0039](../adr/0039-desktop-carries-the-core.md)).

`subscribe` takes an optional channel filter (all channels when
omitted); the daemon replays each populated channel's last value to the new
subscriber, then broadcasts only the channels it asked for.

---

## 7. Lifecycle UX

> **Superseded.** The original "hard-cut, no auto-spawn, no auto-shutdown"
> stance below was reversed. The daemon now **auto-spawns** on first TUI
> launch and **refcounted-lazily self-stops** once the last attached GUI
> disconnects (grace `ROVE_DAEMON_IDLE_GRACE_MS`, default 3s). Shutdown
> never tears down Hosted PTY sessions: their child processes belong to the
> standalone PTY Host, which survives daemon restarts. Two non-gui holds defer
> the idle-stop: an enabled scheduled automation, and a **live Hosted PTY
> session** (`pty-live-hold.ts`) — the daemon is the sole collector of engine
> hook events, and hooks never spawn a daemon, so idle-stopping while engines
> run would drop their events and blank the activity dots. "Live" is the PTY
> Host's own `alive` (child not yet exited) — and note an engine tab's child
> is a shell wrapper that `exec`s into a fallback shell when the engine exits
> (`session-launch.ts` `keepAlive`), so a tab stays live until it is closed,
> not until the engine quits. Combined with the "a task's last tab can't be
> closed" contract (`terminal-tabs-core.ts` `closeTab`), this makes the daemon
> effectively RESIDENT while any task has an open workspace: zero live
> sessions means every task deleted (janitor sweep), children exited
> by hand, or `rove reset`. That residency is accepted — a parked daemon with
> no subscribers pauses its collectors, so it holds the socket and the
> activity registry and little else. This is the live behavior
> — there is no separate AGENTS.md section for it; CLAUDE.md's own "Daemon" bullet
> summarizes it and points back to this doc.
>
> **Explicit residency:** `rove daemon start --resident` turns idle-stop off
> outright (`lifetime.ts` rule 4) for a headless host. It writes
> `daemon.resident` beside the pidfile; any later boot that finds the marker
> is resident too, so a restart from any client keeps it. A `stop`-reason
> shutdown removes the marker; `restart` keeps it (`resident.ts`). See
> [CLI.md § daemon](../CLI-DAEMON.md#daemon).
>
> **Socket succession (issue #10, 2026-08-11):** exactly one daemon may serve
> `daemon.sock`, and losing the path ends residency. A running daemon watches
> its socket's inode (`socket-guard.ts`); if the path is removed or rebound by
> another daemon it stops itself — attached clients' reconnect loops then land
> on the new owner, so a TUI never has to be re-entered to see current state.
> Shutdown cleanup is ownership-checked: a superseded daemon neither closes its
> listener by name (node/Bun unlink the socket PATH inside `server.close()`)
> nor unlinks the socket/pidfile another daemon now owns. Client-side,
> `ensureDaemonReachable`'s stop+spawn sequence is serialized by a
> `daemon.pid.spawn-lock` file so concurrent clients can't twin-spawn daemons.
>
> **Never down a version by accident (2026-12-30, ADR 0039):** two installs of
> Rove share one daemon, so `restartDaemon` picks what to start under the spawn
> lock: its own install, or the one at the daemon's `invocation` when the
> `package.json` there names a newer version (`daemon-core.ts`,
> `versionOnDisk`). It then says in `daemon.stop` which `roveVersion` comes
> next. The daemon refuses a stop with reason `restart` when that version is
> older than its own or missing, as long as its own files are not older. The
> refusal carries the name `PtyStopRefused`, the only one CLIs from 0.9.280 on
> obey. Reason `stop` and `force: true` are never refused.
>
> **A newer window takes the daemon (2026-12-30, ADR 0039):** `joinDaemon`
> (`packages/rove/src/cli/daemon/front-end.ts`) runs before the TUI and
> `rove --web` connect. `createTakeOver` (`client/take-over.ts`) reads
> `daemon.status`, asks `daemonVerdict`, and swaps the daemon under the spawn
> lock, where it reads and asks again. A verdict that has to wait is asked again
> every 5 s for as long as the window is open. There is no time limit: a restart
> cuts off what is in flight. `daemon.status.busy` counts that; for a daemon
> from before the field, `invoking` and routines that fired without a run count.
> The new core must print its version first and answer `hello` within 20 s,
> or 60 s when its process holds the home by then.
> A core that fails is named in `<home>/.rove/daemon.failed` until it starts
> once; nobody leads with it. `<home>/.rove/hold`, in the shape of
> `daemon.core`, stops every take-over; nothing writes it yet. When it names a
> core that is on disk, that core is also what starts. When it names none
> (`{"version":"preview","invocation":[]}`), a service of your own keeps
> starting what it names, unless a newer core ran the daemon last. To start
> exactly its own version always, a service sets
> `ROVE_DAEMON_SPAWN_REASON=explicit-restart`.
>
> An older window follows instead: `coreToFollow` (`client/follow.ts`) is the
> running daemon's core, or the newest one when no daemon runs, and
> `followDaemon` replaces the process with it before anything is read or
> written. `ROVE_FOLLOWED` keeps that to one hand-over. A running bridge asks
> the same whenever its daemon reports another version
> (`rove-bridge/src/transport/follow.ts`).
> Windows has no `execve`: the old process stays as the parent of the new one, so
> the bridge first closes its ports and gives up the relay. An inherited stdin
> pipe that the parent reads would block the child, so a window follows before
> it reads stdin.
>
> With no daemon, `newestStart` picks the newest of its own core, the remembered
> one and the store's. `rove daemon start`, which login services run, hands over
> to that core the same way. The daemon points this home's login services at
> itself when the core they name is older or gone (`client/login-service.ts`).
> A systemd unit is pointed at the new core before the restart, and gets
> `KillMode=process`: the PTY host can live in the unit's control group, and
> systemd's default would end it, and every session, with the daemon.
>
> **Home ownership (2026-08-13):** succession answers "who owns the path", not
> "whose data is behind it". An explicit `*_DAEMON_SOCKET_PATH` outranks
> `*_HOME_DIR` in `paths.ts`, and the TUI stamps the production socket onto its
> own env — which every task terminal it spawns inherits. A `dev:sandbox`
> launched from inside a task terminal therefore bound the REAL socket while
> serving its own empty task index; attached TUIs reconnected onto it and
> rendered "No active tasks" with every task intact on disk. Two guards, because
> either alone leaves the hole open:
>
> - **Isolated launchers drop inherited paths.** `sandboxChildEnv()` deletes
>   `DAEMON_SOCKET_PATH` / `DAEMON_PID_PATH` / `PTY_SOCKET_PATH` / `PTY_PID_PATH`
>   in BOTH env namespaces before stamping its own home.
> - **Clients verify the home behind the socket.** `hello` reports the daemon's
>   `homeDir`; a client whose own home differs throws instead of adopting the
>   task list (`isForeignDaemonHome`). Fatal, unlike the stale-build check —
>   serving another home's data silently corrupts what the user sees. The
>   reconnect loop keeps retrying, so re-syncing needs no TUI restart. A daemon
>   predating the field omits it and is never falsely rejected.
>
> **One home, two sockets (2026-09-04):** both guards above defend one socket
> against the wrong home. The inverse — one home behind two sockets — had
> nothing watching it, because the singleton is keyed on the socket path and
> `socket-guard.ts` watches only its own. Override `*_DAEMON_SOCKET_PATH` while
> leaving `*_HOME_DIR` alone (what the harness and capture isolation recipes
> do) and two daemons serve one state root, invisible to each other: their task
> lists diverge permanently, `savedRepos` is written twice, and `automations.json` and `.config/rove/state.json` race as well — so
> a lock around the task index would not have been enough. Before calling the
> orchestrator factory, `home-owner.ts` acquires an exclusive SQLite transaction
> on `<home>/.rove/daemon.owner.lock`. The lease covers migration, core/store
> initialization, serving requests, and shutdown. Concurrent starts on different
> sockets for the same home cannot both enter the factory. Different homes have
> independent leases.
>
> The lease is released last, so shutdown is bounded: `server-resources.ts` gives
> every cleanup step its own limit inside a 4 s total, logs a step that overruns
> and goes on without it. The socket and pidfile go early; a stop that no longer
> finds a pidfile reads the pid from the held lease (`home-lease.ts`).
>
> The lock database contains no application data and is never unlinked or
> replaced: the inode must stay stable for exclusion to work. SQLite releases
> the operating-system lock on process death, so a killed owner needs no stale
> lock timeout. The lock lives exactly as long as the open database handle, so
> `home-owner.ts` keeps a held lease referenced until it is released; a handle
> only a pending promise knew about could be garbage-collected, and the lock with
> it. This supports local filesystems, like the Unix socket transport;
> a shared network filesystem is not a supported daemon home.
>
> `<home>/.rove/daemon.owner` retains the legacy `pid:socketPath` format. A new
> daemon holding the lease still checks this record and both relevant sockets.
> A responding or wedged socket refuses takeover, and so does a recorded PID that
> is still alive, unless `process-record.ts` proves it is another process: its
> command line is not a Rove daemon's, or it started after the record was
> written. A PID that cannot be looked up still refuses.
>
> Any live PID used to refuse. That was deliberate: a daemon from before the
> lease (September 2026) does not hold the lock, so with its socket gone the PID
> was the only sign of it, and there was no way to tell it from a reused number.
> After a crash or a reboot that number can belong to anything, and Rove then
> did not start until someone deleted the record.
>
> Shutdown first stops accepting work, then cancels further collector passes
> and drains admitted requests, deletion work, and background writes. The
> activity observer cancels effects after pending inventory/process reads and
> waits for protocol upgrades and engine-death persistence already started.
> Core disposal runs before the home lease is released. Failed bootstrap uses
> the same cleanup path, and a throwing cleanup does not skip later releases.
>
> **Session-scoped liveness:** a running hook with a transcript path may only
> be completed by evidence belonging to that session. Marker-capable engines
> are queried through `latestActivityInFile`; null or a failed read means
> unknown, never a fallback to another session's worktree-wide Stop marker.
> Without marker support, the daemon probes only that file's mtime. Missing or
> unreadable files remain unknown. With no transcript path, the existing
> worktree-wide lookup remains available for compatibility.
>
> Unknown preserves the current running claim until its own hook, observer
> evidence, or death signal resolves it; it cannot carry a completion timestamp.
> Task activity and row status use the same urgency order: running, permission needed,
> attention (`dead`, `error`, `rate_limited`), completion, idle.
> The newest timestamp breaks ties within a tier. Both in-flight states outrank
> attention so task-level archive and rewind guards protect work in any tab
> or tab-less source, including an engine waiting for permission. Row-only jobs,
> deletion, restored sessions, and read acknowledgments retain their presentation rules.
> A newer tab-less completion cannot hide a dead tab. Cwd-only hooks match a
> task rooted at the OS home directory only for that exact directory; a
> descendant needs its own tracked task. Explicit task/tab identity still wins.
>
> A same-session terminal signal clears its task rollup too, while a sibling
> or superseded session cannot clear a newer running claim. This intentionally
> retains uncertainty when an older adapter cannot read the identified session.

```bash
$ roved start            # binds ~/.rove/daemon.sock, writes pidfile
$ roved status           # prints pid, uptime, attached clients, task count
$ roved stop             # graceful: tells claude subprocesses to flush, then exits
$ roved restart          # stop + start

$ rove                   # opens TUI, attaches to daemon
$ rove                   # second terminal, second TUI, same daemon
```

If `rove` runs and the socket is missing:

```
$ rove
rove: no daemon running. start it with:
  roved start
```

Hard-cut. No auto-spawn. Two reasons:
- Auto-spawn races: two TUIs starting in parallel both try to spawn,
  one wins, the other ignores its own daemon.
- Clarity: `roved` is a real process the user owns. `roved status`
  is the answer to "what's happening?". Hidden auto-spawn hides that.

---

## 8. Crash recovery

Engine and shell processes are children of the standalone PTY host, not of
the daemon, so a daemon crash or restart leaves them running; the next client
start spawns a new daemon, which reloads the task index from disk. What
survives each kind of failure is in [`SESSIONS.md`](../SESSIONS.md).

---

## 9. Phased implementation

| Wave | Title | Scope |
|---|---|---|
| **D0** | Core extract | Move `Orchestrator`, `TaskIndexStore`, worktree manager, bridge server out of TUI imports. Define a `RoveCore` boundary that is TUI-free — no dependency on opentui or anything that renders. Solid signals stay as an in-process reactive primitive (the TUI happens to consume the same primitive, but the core doesn't depend on rendering). No behavioural change — rove still runs as one process, but `RoveCore` is now a self-contained module. |
| **D1** | Wire protocol + transport | Implement the JSON-line socket server (server-side push + request/response). Reuse the then-current `orchestrator/bridge/server.ts` (since removed) shape. Build a typed client (now `packages/rove-daemon/src/client/`). Both still in-process for now — TUI talks to a "loopback" client that calls the server via the socket inside the same process. Validates the protocol end-to-end. |
| **D2** | `roved` binary | Add `roved` entry point (`packages/rove/src/bin/roved.ts`). Pidfile, signal handling, `roved start/stop/status/restart`. Default socket: `$XDG_RUNTIME_DIR/rove.sock` → fallback `~/.rove/daemon.sock`. TUI now mandatorily talks over the socket; the in-process loopback from D1 is removed. Hard-cut error if no daemon. |
| **D3** | Multi-attach broadcast | Track all attached clients in the daemon. Broadcast events to all of them. Add the `engine_offline` status + reconnect banner to the TUI. Verify: open two terminals, send a message in one, see it stream in both. |
| **D4** (deferred) | Resilience polish | Event seq + replay-since-seq, daemon-side per-client backpressure, socket auth token in path, `roved status --json`, structured logging to `~/.rove/logs/`. Punt until D3 ships and shows what actually flakes. |

D0 → D3 is the MVP. Each wave is its own KOB issue under the epic.

---

## 10. Out of scope (v1)

- Daemon survives `roved` itself dying — no, claude subprocesses die
  with their parent (Unix). Surviving daemon restart requires PID
  inheritance tricks (systemd fd-passing or similar) that aren't
  worth the complexity yet.
- Cross-machine attach (TUI on laptop A, daemon on desktop B). Unix
  socket only. Tailscale/SSH port-forward would work today; native
  remote attach can come later.
- Permission model. `~/.rove/daemon.sock` is mode `0600` and that's
  the auth — single-user assumption. Multi-user shared host is not
  the target.
- TUI hot-reload. Once the daemon split lands, hot-reloading just the
  TUI module via `bun --hot` becomes feasible, but it's a separate
  follow-up — daemon split is the load-bearing prerequisite.

---

## 11. Open questions for the implementer

- **Where does `rove mcp-bridge` live?** Today it speaks to the
  orchestrator in-process via the bridge socket. After D2 it should
  attach to `roved` the same way the TUI does. Question: does the
  bridge become just another client of the daemon protocol, or does
  it keep its own socket? Probably the former — one protocol, one
  socket — but verify that the MCP tools' latency budget tolerates
  going through the same broadcast bus.
- **Composer draft persistence.** Decision said "TUI-local". But if
  Jackson types a long message and the TUI crashes, that draft is
  gone. Open question whether to checkpoint draft to disk per-TUI.
  Probably not in v1.
- **Settings sync.** Theme/keybinding files on disk are already
  shared (both TUIs read the same `~/.rove/config.json`). What
  happens if TUI A flips theme and TUI B's already-rendered tree
  doesn't notice? Probably needs a `settings.changed` event from the
  daemon (or just a file-watcher in each TUI). Defer to D4.
