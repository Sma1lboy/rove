# Engine internals

Contributor-facing mechanics behind [`docs/ENGINES.md`](../ENGINES.md): the
engine-owned contract, hook wiring, and activity-state detection. Ground
truth is [`packages/rove-core/src/engine/core/registry.ts`](../../packages/rove-core/src/engine/core/registry.ts);
if this file and the registry disagree, the registry wins.

## The engine-owned contract

Per-vendor wiring lives in exactly one place: the engine registry. Every
built-in engine registers an entry exposing:

- `identity` — product/assistant names and copy (e.g. the composer
  placeholder `Ask Claude…`). Neutral layers (TUI, web, orchestrator) read
  these and must never hard-code vendor strings.
- `capabilities` — model catalog, permission modes, context-window math.
- `history` — a reader over the engine's on-disk transcript store (auto-title,
  recap, and activity polling).
- `detectAccount` — a read-only binary + login probe (Settings → Accounts,
  `rove doctor`).
- `createHookAdapter` — installs activity hooks into the engine's own config
  file so sessions report normalized events.
- `skillsDir` — the user-level dir the engine loads agent skills from, or null
  when the engine isn't set up here; `keepAgentsSetUp` and `rove skill install` copy into it.
- `createTurnDetector` — turn-completion detection for the chat tab.
- `defaultCommand` / `displayName` / `effortLevels` / `terminalTitle` /
  `quotaUsage` — launch argv, labels, reasoning-effort flags, OSC title
  policy, and the subscription-quota probe.

Adding an engine means one new registry entry plus its vendor-local modules;
no neutral code names a vendor.

## Account detection

Detection is **read-only**: Rove never writes to engine config for this, and
never shells out to a status subcommand. The on-disk files are the source of
truth those subcommands print anyway. Anything that isn't cleanly "logged in"
/ "not logged in" (unreadable file, corrupt JSON, malformed JWT) surfaces as
a warning instead of pretending to be "not logged in".

| Engine | Account file read | What counts as logged in |
|---|---|---|
| `claude` | `$CLAUDE_CONFIG_DIR/.claude.json` (default `~/.claude.json`) | `oauthAccount.emailAddress` present |
| `codex` | `$CODEX_HOME/auth.json` (default `~/.codex/auth.json`) | `tokens.id_token` JWT (ChatGPT login, with plan claim) or a non-empty `OPENAI_API_KEY` |
| `copilot` | `$COPILOT_HOME/config.json` (default `~/.copilot/config.json`) | `COPILOT_GITHUB_TOKEN` / `GH_TOKEN` / `GITHUB_TOKEN` env, else a token-ish key in the config |
| `kimi` | `$KIMI_CODE_HOME/credentials/kimi-code.json` | non-empty `access_token` (the JWT carries no email claim, so no email is shown) |

The new-task dialog hides engines whose CLI binary isn't installed (a
`which`-style probe, memoized per process). Custom engines are always shown:
"the user added it" counts as available, and a missing binary just fails to
launch with a shell error.

## Hook integration

Rove learns what a session is doing (turn started/finished, rate-limited,
waiting on a permission prompt) from the engine's **own hook mechanism**, not
polling. Each engine's hook adapter translates vendor events into neutral
verbs and points them at `rove hook <verb>`, an internal CLI subcommand that
reports the event to the daemon. The daemon maps the hook's `cwd` (or the
inherited `ROVE_TASK_ID` / `ROVE_TAB_ID` env vars, with `ROVE_*` aliases) to a
task and folds the event into the task's activity badge.

```mermaid
flowchart LR
    A[engine hook fires<br/>in any session] --> B[rove hook &lt;verb&gt;<br/>never spawns daemon, always exits 0]
    B --> C[daemon: cwd/env → task]
    C --> D[task activity badge<br/>+ mod events]
```

Install is **default-on and global**: when the daemon or the TUI starts,
`keepAgentsSetUp` (`packages/rove-core/src/engine/routing/agent-setup.ts`) writes Rove's hooks into
each hook-supporting engine's user-level config file. The merge is idempotent
and merge-safe — your own hooks for the same events are preserved; Rove
replaces only its own entries, identified by the `rove hook` command
substring — and never blocks launch.

### Claude: `~/.claude/settings.json`

| Claude hook event | Neutral verb |
|---|---|
| `SessionStart` | `session-start` |
| `UserPromptSubmit` | `turn-start` |
| `Stop` | `turn-complete` |
| `StopFailure` | `turn-failed` (classified: rate limit / billing / other) |
| `Notification` (`permission_prompt`, `elicitation_dialog`) | `awaiting-input` |
| `SessionEnd` | `session-end` |
| `PreCompact` / `PostCompact` | `pre-compact` / `post-compact` |
| `SubagentStart` / `SubagentStop` | `subagent-start` / `subagent-stop` |
| `PreToolUse` / `PostToolUse` / `PostToolUseFailure` | `tool-pre` / `tool-post` / `tool-failed` (gated, see below) |

### Codex: `~/.codex/hooks.json`

Codex uses the same settings-file shape. Wired: `SessionStart`,
`UserPromptSubmit`, `Stop`, `PreCompact`, `PostCompact`, and the gated
`PreToolUse` / `PostToolUse`. **Not wired:** `turn-failed`, `session-end`,
and `awaiting-input`. Codex's only waiting signal is `PermissionRequest`, an
allow/deny *decision* hook, and installing an observer there could interfere
with Codex's approval flow. The polling fallback covers those states.

Codex also won't run a non-managed hook until you trust it once via `/hooks`
(or launch with `--dangerously-bypass-hook-trust`). Rove writes the
definition but never auto-bypasses trust, so Codex activity badges light up
only after you approve, by design.

### Pi and OMP: a generated extension module

The pi family has no hook TABLE to merge into. Its extension points are
TypeScript modules discovered from `<agent dir>/extensions/*.ts`, so the
adapter's `globalSettingsPath()` is the module Rove WRITES —
`rove-activity.ts` — and install is a whole-file write (skipped when the
bytes are unchanged, so a launch does not churn the mtime). Both CLIs load
its default export and dispatch the same `pi.on(...)` event names, so one
generated file serves `pi` 0.80.6 and `omp` 18.1.17.

The extension is the one hook install that calls an ENGINE API:
`pi.exec(command, args)` spawns `rove hook <verb> --engine <id>` with the
engine's environment inherited. It cannot pipe stdin (that API fixes stdio to
`["ignore","pipe","pipe"]`), which is why the payload rides argv via
`rove hook --payload <json>` instead of Claude's stdin channel.

| pi-family event | Neutral verb |
|---|---|
| `session_start` | `session-start` |
| `turn_start` | `turn-start` |
| `agent_end` (skipped when `willContinue`) | `turn-complete` |
| `message_end` (assistant, `stopReason: "error"`) | `turn-failed` (classified from the error text; message-level and gated, unlike Claude's StopFailure) |
| `message_end` (assistant, `stopReason: "aborted"`) | `turn-interrupted` |
| `auto_retry_end` (`success: false`) | `turn-failed` — a retry that recovered reports nothing |
| `tool_approval_requested` (OMP only) | `awaiting-input` (`waiting: permission`) |
| `tool_call` for the `ask` tool (OMP only) | `awaiting-input` (`waiting: input`) |
| `tool_approval_resolved` (OMP only) | `turn-start` — the turn resumes |
| `session_before_compact` / `session_compact` | `pre-compact` / `post-compact` |
| `tool_call` / `tool_result` | `tool-pre` / `tool-post` / `tool-failed` (gated) |
| `session_shutdown` | `session-end` (the one report awaited, so it survives exit) |

Install writes nothing when the agent directory does not exist (`~/.pi`,
`~/.omp`): there is no CLI to read the file. Only pi needs a trust
pre-answer (see `piTrustWorktree`); OMP has no project-trust gate.

### Copilot and custom engines

No hook mechanism is wired (`NoopHookAdapter`); install is a no-op and
nothing is written to their config.

### The `tool.*` volume gate

The tool-family hooks fire on **every tool call of every session
machine-wide**. They're written into the engine config **only while an
enabled mod declares a `tool.*` event hook** (`modsWantToolEvents` in
`src/cli/hook-cmd.ts`, re-synced on every launch, so installing or removing
such a mod takes effect on the next Rove start). The other activity hooks
are always installed.

A Rove started on a state directory of its own (`ROVE_HOME_DIR`: a sandbox, a
test) shares the user's engine configs but not their mods or version, so its
launch only adds hooks to engines that have none and leaves existing ones as
they are. Installing from Settings always writes.

### Retired worktree hooks

Rove installs no worktree hook today. Two were removed, and each launch
uninstalls both wherever they were written:

- **`PostToolUse` (Bash) watch observer** — fired `rove hook worktree-created`
  after every Bash call to archive the task pinned to a removed worktree.
  Archive was removed (issue #75), leaving a hook that did nothing while still
  spawning a process — ~170ms per Bash call, in every session on the machine.
  Retired 2026-08-30; the removal path stays so already-registered users get
  the entry dropped on their next launch.
- **`WorktreeCreate` provider hook** (0.7.4–0.7.9) — a *provider* hook, so its
  mere presence made Claude Code delegate worktree creation to Rove's observer
  (which returns no path) and broke `claude --worktree` everywhere. `rove hook
  setup` survives only as a deprecated cleanup no-op.

Adoption is explicit only: `rove add .`, `rove adopt`, or New session → Adopt
Worktree. A session starting in a worktree Rove did not create adds no task.

### Invocation contract

`rove hook <verb>` is internal: engines fire it, you don't. It keeps the
legacy binary name on purpose — a hook file outlives the launcher that wrote
it, so `roveHookInvocation()` persists the guaranteed `rove` alias rather than
a name a future PATH may not carry. Two guarantees
are load-bearing — it **never spawns the daemon** (a session's event waits in
`~/.rove/hook-spool` for the next daemon; any other event is dropped), and it
**always exits 0** (a hook must never fail the engine's action).

Inside a Rove session the `rove` on `PATH` is a small zsh script. While a
daemon is reading `~/.rove/hook-spool`, the script writes the event there and
exits without starting the CLI ([ADR 0009c](../adr/0009c-hooks-and-self-relaunch.md) 5a–5f).
Set `ROVE_HOOK_DEBUG=1` to force the CLI path.

## Activity state detection

The sidebar badge (working / done / needs-input) is fed by **three layers**,
merged hook-wins (`src/tui/workspace/turn-state-merge.ts`):

1. **Hooks** (claude, codex, kimi, pi, omp). Authoritative while reporting: a
   hook-driven `engine-state` push supersedes anything the pollers conclude.
   `needs_input` is **hook-only** — no amount of polling can distinguish
   "waiting for a permission prompt" from "thinking".
2. **Turn detectors** — transcript-based completion detection per engine
   (`src/engine/turn-detector.ts`). `ClaudeTurnDetector` watches the JSONL
   transcript for assistant-message markers; `CodexTurnDetector` watches the
   rollout log for `task_complete` / `turn_complete` / `turn_aborted`. This
   covers hook-less or untrusted sessions of hook-capable engines.
3. **Quiescence/mtime fallback** — for engines with no markers (copilot) the
   daemon watches the latest transcript mtime; a session that goes quiet
   reads as done.
4. **Screen manifests** — a declarative last resort for engines with no
   transcript at all: the poll classifies the captured screen against the
   engine's own `screenManifest` rules (`src/engine/screen-state.ts`). This
   is what badges the contrib catalog and mod engines, and it is the
   *whole* reason contrib is a category — a catalog entry is a name, a
   launch command, and these rules. An engine with no manifest and no
   history reader (a genuinely custom one, registered with only a launch
   command) has nothing to read either way, and its badge stays dark. Rove
   labels *that* gap honestly rather than guessing.

Which engine gets which tier is decided by the tab's LIVE process identity,
not its recorded vendor (`engine/foreground.ts`) — so that walk must be able
to name every engine that can badge, contrib and mod ids included.

Because hook delivery can lapse (daemon restart, dropped event), a ~10-minute
watchdog caps how long a stale "working" badge survives without confirmation.
The poll loop runs every ~2 s against the daemon's shared transcript-activity
slice, and it also spots a hand-launched `claude` in a plain shell tab (via
the OSC window title) so even unmanaged sessions get a badge.

**Daemon-side arbitration** (2026-08): each tab's activity record keeps
**one slot per source** — a `hook` slot written by `report()` and an
`observed` slot written by the PTY/foreground observer's `observeTab()` — and
ONE pure function arbitrates them
(`packages/rove-daemon/src/daemon/activity/activity-arbitrate.ts`):

1. a hook entry in a sticky state (`turn_complete` / `permission_needed` /
   `error` / `rate_limited`) always wins — observation never dims an
   attention state;
2. a hook `running` wins unless an observed `rest` fact is **fresher than the
   claim** and the claim is older
   than `correctHookRunningAfterMs` — the one correction, covering ESC
   interrupts and dead engines;
3. any other hook entry wins;
4. no hook entry → the observed slot wins (`running` re-seeds a busy dot
   after a daemon restart; `idle` is the known-idle marker that stays
   distinguishable from "no signal" = unknown).

Writers never edit each other's slot, so adding a source means adding a slot
plus one rule — not special-casing another writer. A hook event supersedes
its tab's observed slot (hooks are authoritative while the engine lives); a
hook idle clears the tab's record outright. Only hook slots get the lapse
watchdog; observed entries are retired by the observer's own poll.

The user-visible consequence: **only engines whose hooks report a wait can
show needs-input** (claude, kimi, omp — the pi family's `pi` has no approval
prompt to report); every other engine tops out at working/done.

## Terminal titles

Claude, Codex and OMP own their OSC title while visible
(`terminalTitle.ownsStatus`), so neutral tab chrome doesn't prefix a
duplicate turn glyph. The title stream IS the tab label — Rove strips only
the engine's own status decoration (`terminalTitle.statusPrefixes`, drawn in
Rove's glyph column instead) and never rewrites the name. Vendor identity
comes from the process tree, never from matching the title string.

An engine's title is only as good as what the engine has to put there, so the
policy (`src/engine/terminal-title.ts`) carries two engine-declared knobs — one
to ask for a better title, one to reject a title that still isn't a name — so
no neutral layer ever names a vendor:

| Knob | Meaning | Declared by |
|---|---|---|
| `launchArgs` | ask the engine for a better title at launch | codex: `-c tui.terminal_title=["activity","thread-title"]` |
| `sessionIdFromTitle` | the title IS a session id — don't render it, and name the tab from that session | codex: its thread UUID |
| `attentionPrefixes` | the title says "blocked on a human" — refuse a `rest` verdict for it | omp: `π !` |

An engine whose bad title carries no session id at all would need a sibling
knob beside `sessionIdFromTitle`; none does today, so none exists.

Codex's `thread-title` segment is documented as "the thread title, **or the
thread identifier when unnamed**", and an unnamed thread stays unnamed, so
codex tabs reported a bare UUID. Rove reads that id back (it names the rollout
under `~/.codex/sessions/**`) and labels the tab with the conversation's
first prompt instead — the same rung claude tabs use, one they could not reach
before because codex accepts no caller-set `--session-id`. The judgement is
display-side: snapshots that already recorded a UUID heal without a migration,
and the moment codex names a thread its real title wins again.

OMP's separator IS its run state (`π ⠋` working, `π >` at rest, `π !` blocked),
which is what `attentionPrefixes` exists for: without it, an approval pause
would read as `rest` and the ESC-interrupt observer would idle a turn the
engine is merely waiting on. Pi writes `π - <session name> - <cwd>` and no
state at all, so it declares `ownsStatus: false` and only strips its brand.

## Transcript readers

Each engine with a verified on-disk format ships a reader behind the neutral
`EngineHistoryReader` contract: session ids for a worktree (oldest-first),
messages for a session id, and the newest transcript mtime used by activity
polling.

| Engine | Transcript store |
|---|---|
| `claude` | `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl` |
| `codex` | `~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-<ts>-<uuid>.jsonl` |
| `copilot` | `~/.copilot/session-state/<id>/` (`workspace.yaml` records the cwd) |
| `pi`, `omp` | `<agent dir>/sessions/<encoded-cwd>/<timestamp>_<session id>.jsonl` — pi encodes the cwd absolutely, OMP relative to the home/temp root (both spellings are read, because OMP's own store holds directories written by either rule) |

Readers are best-effort: size-bounded, tolerant of corrupt entries, and they
never throw. A missing or unreadable transcript degrades to "no session"
rather than an error in the UI. Engines without a verified format (Kimi,
custom engines) share an explicit `EMPTY_HISTORY` sentinel so neutral code
can label the gap explicitly (`supportsStructuredHistory`, used by
`rove api read-output`) instead of confusing "no reader" with "reader found
nothing".

## Session handoff

Rove never converts one vendor's transcript into another's format — every
engine can read a JSONL file, and a converter would rot on both sides' format
changes. Instead the target engine starts a FRESH session in the same
directory whose first prompt names the task, the previous engine, the worktree,
and the absolute path of that session's transcript, and tells it to read what
it needs from there (`src/engine/session-handoff.ts`).

The prompt also carries the user's last request and a bounded excerpt (about
8 KB, oldest turns dropped first, the newest always kept) of the latest
user/assistant text. That excerpt comes from the neutral
`EngineHistoryReader.readHistory` messages, never from the vendor file, so the
first prompt already holds the context even if the new engine never opens the
transcript. Tool calls and their output stay out of it.

The brief also marks the transcript and excerpt as untrusted historical data
(they contain arbitrary tool output), makes the working tree authoritative, and
asks the new session to state where the old one stopped — that sentence is how
you verify the handoff landed.

Entry points, all running `planWorktreeHandoff`: "Continue in another engine…"
on the tab and row menus (web and TUI) and on the dead-engine notice, `ctrl+a c`,
and `rove api add --no-worktree --command <engine> --handoff-from tab-N`.

A handoff needs the source engine to expose a transcript path
(`EngineHistoryReader.transcriptPath`).
