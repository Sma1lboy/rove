# ADR 0006 — The client's copy of daemon state

- Status: accepted
- Date: 2026-12-01

## Context

`RemoteOrchestrator` (`packages/rove-client/src/client/`) holds a client's copy of what the daemon knows, and `MachineHub` (`src/machines/`) holds one such connection per other machine. These rules were comments in that code until ADR 0004 moved them here.

## Decision

### Connecting and reconnecting

1. Only a `gui` connection may start a daemon. It holds the daemon's refcount, and on a socket drop it reconnects with `ensureReachable`. A `pane` only retries the existing socket: the daemon stops itself 3 seconds after the last gui quits while tmux panes live on, and a pane that could spawn one would defeat that. A pane still has to retry, or its task list freezes at the last snapshot.
2. A gui's first retry waits a random 0–400 ms. After a shared daemon drop every gui wakes in the same tick; staggered, the first one spawns the daemon and the rest find it.
3. Close events and a manual reconnect share one retry loop (`singleFlightReconnect`), so two handshakes never race.
4. One failure is permanent: this process's install was deleted, so there is nothing to re-exec. The loop reports it once through `onFatal`, stops, and `staleInstallSignal` stays set.
5. Failed attempts are logged on the first and every tenth, up to 100. Without the ceiling, orphan panes retrying for days against a dead daemon fill the log.
6. The client checks the protocol version too, because an old daemon has no server-side check.
7. A local daemon serving a different home directory is rejected before any of its state is believed. A sandbox daemon on the production socket would otherwise hand back an empty task list and blank the sidebar. Throwing keeps the retry loop running until the real daemon is back. A machine connection sets `expectForeignHome` and skips this; the wrong machine is caught by the hostname / homeDir / daemonPid triple.
8. A patch upgrade keeps the protocol version, so the build version from `hello` is the only sign of a stale daemon. It is set on every handshake, which also clears the banner after a restart.
9. `daemonRestartingSignal` is set only by a `daemon.stopping` frame with `reason: "restart"` and cleared by the next handshake. It is not a stand-in for a socket drop; it keeps `planSelfRefresh` from stopping a daemon someone else is replacing.

### Channels and their absence

10. A channel the daemon may not have is gated on `hello.capabilities`. With the capability and nothing published yet, the cell is an empty map: trust pushes, run no local polling. Without it the cell is `null` and the local poller runs, including after reconnecting to an older daemon. The fallback is per connection, never per row.
11. A consumer that passes `channels` and leaves out `task.snapshot` gets no task hydration from `hello` and a null `worktreeChangesSignal()`. An older daemon ignores the filter; the extra events are unread and harmless.
12. A field an older daemon omits means "leave it alone", never a reset. `decodeUiPrefsPayload` owns these defaults: `locale` absent is unset, `transparentBackground` absent is true (matching the watcher and the persisted prefs), `theme: null` keeps the pane's theme and still applies the rest of the payload.
13. `deserializeTask` still accepts `kind: "main"` and `scratch` from a daemon one version behind on another machine.

11a. The task list arrives as deltas. A client that subscribes with `taskDelta: true` gets one full `task.snapshot` (with `seq`) on subscribe, then `task.delta` frames (`seq`, changed rows, removed ids, and the full id order only when membership or order changed) instead of further snapshots. A delta whose `seq` is not the next one makes the client re-read `task.list` with `published: true`, which returns the last published list and its `seq`; a delta at or below the current `seq` is ignored. A client too far behind gets a full `task.snapshot` in place of its queued deltas (ADR 0014c #7). An older daemon ignores the flag and keeps sending snapshots; a client that does not send it still gets snapshots from a newer daemon. Unchanged rows keep their `Task` object between updates.
11b. The task list carries no prompt text for a client that also subscribes with `taskPrompts: false`: a row that has a prompt (an empty one counts) says `hasPrompt: true` instead. The flag covers the first `task.snapshot`, the deltas, the replacement snapshot for a client that fell behind, and `task.list` with `published: true`. `RemoteOrchestrator` sends it, along with `hello {tasks: false}`, because the subscribe reply brings the list anyway. The text is read with `task.get` when something needs it: Run again, the bridge's `task.get`, and matching a session by its first message (`TranscriptOrigin.loadPrompt`, called by `taskSessionId` and `searchTasks` only for engines that match that way and tabs with no recorded session). Check `hasPrompt` before concluding that a task has no prompt. A client that does not send the flag, a mod included, still gets every prompt; an older daemon ignores it, and its rows arrive with `prompt` and no `hasPrompt`, so both forms must be read. A connection to another machine does not ask for the short form, because its rows are passed on in the `machines` channel to windows that may be older.

### Reading events

14. A malformed payload is dropped and logged, and the previous value stays. For `usage.context` and `usage.snapshot` one bad field drops the whole payload; nothing is coerced.
15. The Inbox and gates are filtered per item: one row this build cannot read costs only that row. If every item is unreadable the previous snapshot stays; an empty Inbox arrives as `items: []`.
16. Mod-published channels (`task.tokens`, `mod.ui`) are checked field by field. Their publishers are third parties.
17. The daemon replays every channel on reconnect. A map channel writes its cell only when the value changed, so a replay does not re-render every reader. Adding a map channel is one row in `remote-orchestrator-map-events.ts`.
18. `tabs.changed` reaches listeners one event at a time and is never coalesced like the state cells, so two quick changes both land.
19. `graphics.write` is written straight to fd 1 by a gui and nowhere by a pane. It is not stored, because a stored picture would replay on every reconnect, and it is skipped when stdout is not a TTY.

### Engine state

20. The task-level state comes only from task-level events (no `tabId`). The daemon owns that rule in `activity-rollup.ts`; the client does not derive it again.
21. A tab that went idle keeps its entry. A missing entry draws as unknown, which must differ from "said idle".
22. Entries are removed only on an explicit `idle`, which a task deleted mid-turn never sends. So engine state and in-flight jobs are pruned against every `task.snapshot`.
23. Lifecycle marks clear on turn end and on the next running edge, since an Esc-interrupted turn may send neither idle nor stop. Compaction keeps no client state for the same reason: Esc during `/compact` cancels its end event.
24. In `task.jobs`, presence means running. `done` and `error` remove the entry, so a replayed final payload changes nothing. The outcome goes to the caller of the blocking RPC.

### Other machines

25. The hub runs in the daemon and publishes on `machines`; clients read that and hold no connection of their own. With no machine registered, the merged task signal is the local task array itself.
26. The hub connects to each machine as `gui`. As a pane it would not hold the remote daemon open, which stops 3 seconds after its own last window closes, and the row would flap.
27. The hub never subscribes to a peer's `machines` channel: two hubs reading each other would wake each other forever.
28. A machine's state follows its daemon connection, not the tunnel. A forwarded socket keeps accepting after the far daemon dies, because ssh answers locally.
29. A failed probe falls back to the socket paths already known, so the tunnel's backoff waits out a machine that is only asleep. Connections are not awaited: an asleep machine must not delay the others.
30. A row shows the alias, never the hostname. `error` may name hosts and paths; `reason` is the class that is safe to show on the web.
31. Local tasks are stamped with an origin too, so no consumer reads a missing `origin` as "local".
32. A file sent to another machine crosses the forwarded daemon socket in 1 MB parts. ssh's stdin is not used, because a Windows login shell reads part of it first.
33. `rpc` exposes only `request`. Handing out `subscribe` or `close` would let one caller take down the whole UI's event stream.

## Consequences

`failingChecks` and `rerunFailedChecks` spawn `gh` in the daemon on every call. Call them on demand; never poll.
