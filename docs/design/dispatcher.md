# Field-notes dispatcher (v1)

Status: shipped behind `experimental.dispatcher` (Settings → Dev). Off by default.

## What it is

Rove runs many agent sessions on one repo in parallel, and each one rediscovers the same gotchas (the build flag, the flaky test, the API trap) from scratch. The dispatcher closes that loop: **a worktree session that resolves a non-obvious, repo-level gotcha files a one-line field note; the repo's main session — the dispatcher — receives it and relays it to the in-flight tasks that would benefit.** Knowledge gets paid for once.

Design decisions (2026-06-13):

- **The dispatcher does NOTHING about merge conflicts.** A true conflict only matters at integration time, the colliding branch might be a throwaway, and early forced merges pollute branches with content that may never land — resolution timing belongs to humans and the tasks themselves, not to the dispatcher.
- **Dispatcher = the repo's `kind: "main"` task.** No new task kind, no designation state. On the web board it surfaces only when the board is scoped to a single project (chip opens the peek drawer).
- **Full autonomy, no approval gate** — bounded by effectors instead: the dispatcher can *read* (`rove api collect`) and *message sessions* (`rove api dispatch`); it has no verb that mutates tasks, statuses, or worktrees. Worst case is a stray FYI.
- **Rules where unambiguous, agent where ambiguous.** Addressing (author → that repo's main task) is daemon code; *who benefits from a note* is the dispatcher agent's judgment.

```mermaid
flowchart LR
  W["worktree session\n(resolves a gotcha)"] -- "rove api note" --> RPC[note.file RPC]
  RPC -- "session.deliver (source: note)" --> Bus((daemon bus))
  D["dispatcher\n(main session)"] -- "rove api dispatch" --> RPC2[session.deliver RPC]
  RPC2 -- "source: dispatcher" --> Bus
  RPC2 -- "paste into the live hosted session" --> S[(target task's session)]
  Bus -- "SSE fallback: no hosted session answered" --> SPA[web SPA]
  SPA -- "ensureEngineTab + /pty/send" --> S
```

## The pieces

| Piece | Where | Job |
|---|---|---|
| `rove api note --task-id <id> --text <line>` | `rove-api/src/cli/api-cmd.ts` | A session files a discovery. |
| `note.file` RPC | `rove-daemon/src/daemon/handlers/handlers.ts` | Addressing only: find the author's repo's main task, forward over `session.deliver` with provenance (`[ROVE FIELD NOTE] from "<author>" (task <id>): …`). Accepted-but-unrouted when the repo has no main task or the author *is* the dispatcher. |
| `session.deliver` RPC | `rove-daemon/src/daemon/handlers/session/handlers-ui.ts` | Delivers. Pastes into the task's live hosted engine session through the same adapter `send` uses (never spawns) and reports `delivered`. Only a `no-session` miss falls through to the channel below — publishing after a successful paste would make a listening browser paste it twice. |
| `session.deliver` channel | `rove-daemon/src/daemon/contracts/protocol.ts` | The browser fallback: "paste this text into task X" — an address, not a delivery, because the SPA mints its own tab ids and its sessions are invisible to the PTY host. EVENT semantics; consumers dedupe on `at`. |
| `rove api dispatch --task-id <id> --prompt <text>` | api-cmd + `session.deliver` RPC | The dispatcher's relay. Daemon-routed on purpose: it delivers only into an ALREADY-hosted session, where `rove api send` would start the task's canonical Hosted PTY session — and starting one beside a browser-owned session can create a duplicate engine. |
| `noteFilingProtocol` + `worktreeProtocol` | `rove-core/src/engine/interactive-command.ts` | Worktree (card) sessions get ONE composed `--append-system-prompt`: status self-report (gated by `experimental.autoStatus`) + note filing (gated by `experimental.dispatcher`). |
| `dispatcherProtocol` | same | The main session's role prompt: relay verbatim with provenance, only to tasks whose work plausibly touches the same area, never back to the author, never twice, no conflict actions, no git outside its own cwd. |
| Protocol CLI invocation | `roveApiInvocation()` | Commands in protocols bake the environment-correct invocation (packaged → `rove api`, or the `rove` alias when invoked that way; source checkout → the dev bun line), so a dev sandbox agent never drives a stale global install (BAD_VERB field bug). |

## v2 — notes persist and seed the next session (2026-08-08)

v1's loop was open at the far end: a note reached whichever sessions happened to be in flight, then evaporated with the dispatcher's transcript. A gotcha resolved on Monday was invisible to Tuesday's worktree, so the fleet re-paid for the same discovery indefinitely.

v2 closes it with a store and a recall block — no retrieval layer, no embeddings:

```mermaid
flowchart LR
  W["worktree session"] -- "rove api note" --> RPC[note.file]
  RPC --> Store[(notes.json\nper repo, newest 50)]
  RPC -- "session.deliver" --> D["dispatcher\n(live relay, unchanged)"]
  Store -- "read at launch" --> N["NEXT worktree session\n(--append-system-prompt)"]
```

| Piece | Where | Job |
|---|---|---|
| `NotesStore` | `rove-daemon/src/daemon/stores/notes-store.ts` | Append-only, keyed by git common-dir (the issue-store convention), newest `NOTES_RETENTION_CAP` (50) kept per repo. |
| `note.file` (extended) | `handlers-ui.ts` | **Persists first, then routes.** A note filed with no dispatcher seat is no longer a loss; a store failure degrades to routing-only and never errors the author. |
| `note.list` RPC + `rove api note-list --repo` | `handlers-ui.ts` / `verbs.ts` | Read the accumulated notes back. |
| `readFieldNotes` | `rove-core/src/state/issues/field-notes.ts` | Sync launch-path reader (matches on `repoRoot`). A missing or corrupt store is "no notes" — recall must never block a session from starting. |
| `noteRecallProtocol` | `engine/interactive-command.ts` | Renders the newest `NOTE_INJECTION_CAP` (15) into the worktree session's existing `--append-system-prompt`, as **claims with provenance, not instructions** — a stale note must lose to what the session observes. |

Recall rides the same `experimental.dispatcher` switch and the same single injection point as note filing.

## v3 — notes are stored only, never relayed (2026-11-09)

The live relay cost 1+N turns per note: one on the main session, then a `dispatch "[dispatcher] FYI from …"` to each task the dispatcher picked. The launch-time recall already carries every note to the next session, so v3 drops the relay:

- `note.file` persists and returns `{ ok, persisted }`. It publishes nothing on `session.deliver` and starts no turn anywhere. The mod `note.filed` event loses its `routed` field.
- The main session gets the same recall block as worktree sessions, appended to its `dispatcherProtocol`.
- `dispatcherProtocol` no longer mentions field notes or relaying. It keeps `collect`, `dispatch` (no fallback to `send`), no conflict actions and no git in other worktrees.

The v1/v2 tables above describe the relay as it was; where they disagree with this section, this section holds.

## v4 — no dispatcher seat (2026-11-16)

A project is a saved repo, not a `kind: "main"` task, so there is no repo-main session to brief: `dispatcherProtocol` is gone and every session launches with the worktree protocol. Notes still persist and seed each new session's recall block under `experimental.dispatcher`; `rove api dispatch` stays as a plain relay verb. Where the sections above name the main session or the main task, this section holds.

**Why full injection rather than retrieval:** a repo's note count is bounded at 50 by the store and 15 by the prompt. At that size, filtering costs more than it saves. The upgrade path if a repo genuinely outgrows it is filtering by touched path — not a vector store.

## Known limits

- **A note reaches only sessions launched after it.** A session already running never sees it.
- **Claude-only injection**, same as the status protocol.
- **No board rail for notes** — `rove api note-list` is the only reader UI.
- **No dedup on filing**: the recall block asks the agent not to re-file a note that restates an existing one; nothing enforces it.
- **Trust is deliberately deferred**: agent-authored text flows into other agents' inputs with no human gate, and persistence now means a wrong note outlives the session that wrote it. Revisit before any default-on.
