# ADR 0009b — API PTY delivery, tabs, liveness, and `read-output`

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-api/src/cli/api/` owns headless prompt delivery, tab lifecycle verbs, liveness reads, and `read-output` paging. These rules were comments in that code until ADR 0004 moved them here. Freeze/restore mechanics live in [`docs/design/pty-freeze.md`](../design/pty-freeze.md).

## Decision

### Prompt delivery and session admission (`pty-delivery.ts`, `exact-tab-delivery.ts`, `engine-admission.ts`, `handlers-tasks.ts`, `runtime.ts`)

1. `deliverHostedPrompt` spawns a canonical session only when no session is alive for the task; alive tabs with no resolvable engine throw `NO_ENGINE_TAB` rather than falling back to a spawn. A silent fallback once booted an extra engine at the main repo while both sides believed the message had delivered.
2. Both `deliverHostedPrompt` and `deliverToExactTab` check `enginePresence` on the session's process tree before pasting, so a prompt never runs as shell commands in a keepAlive fallback shell. An unreadable process table refuses rather than claiming the tab is a shell; on `--tab`, any running engine passes so cross-vendor sends work.
3. Neither `deliverHostedPrompt` nor `deliverToExactTab` calls `pty.detach` after writing, because they never attached and a detach clears a parked TUI's exact-delta restore state.
4. `deliverHostedPrompt` omits `cols` and `rows` when opening a session so a lost create race cannot resize the winner's session. A non-restored dead canonical session is killed before `pty.open` (ordinary corpses are view-only and ignore the launch spec), whereas a freeze-restored one is left for `pty.open` to respawn in place.
5. `deliverHostedPrompt` probes a fresh argv-delivery spawn for 3 s (`ENGINE_START_PROBE_MS`) rather than waiting through a repo init script. An unfinished init marker returns `delivered: true, engineReady: false` with a `reason` instead of blocking on dependency install, and re-checks once after listing in case init finished mid-probe.
6. `deliverHosted` (`runtime.ts`) records the newly started `sessionId` on the tab even when a snapshot already exists. `publishCliTabSnapshot` is write-once and would otherwise leave a previous conversation's id after a host-restart respawn.
7. `deliverHosted` passes `--plain` when forwarding a prompt that already carries peer provenance so a second wrapper cannot stack two headers.
8. `countLiveEngineSessions` (`engine-admission.ts`) counts a pending launch shell (`-c`) as holding a slot, excludes keepAlive's bare login shell, returns `tabs.length` when the process probe fails so a probe error never frees slots, and skips the cap when attaching to a key that is already alive.
9. `sendNow` (`handlers-tasks.ts`) reads `activityView` before pasting so a paste into a failed session still reports that state, arms `--expect-report` before pasting because a failed turn can fire its hook within milliseconds, marks owed gate answers delivered only after delivery confirms, and cancels an armed delivery or rolls back `--replace` only when `promptMayHaveLanded` is false.
10. `resolveDispatcherTab` (`dispatcher.ts`) returns the dispatcher's tab only when it is alive and falls back to the canonical live engine tab only when `running` is true, refusing rather than cold-starting an engine for a reply.

### Tabs, revive, split, and handoff (`tab-new.ts`, `tab-launch.ts`, `tab-respawn.ts`, `tab-revive.ts`, `tab-split.ts`, `handoff-replace.ts`, `runtime.ts`, `handlers-interrupt.ts`)

11. `openNewTab` (`tab-new.ts`) and `spawnCommandTab` (`tab-launch.ts`) allocate and persist the tab row through `tabs.apply` before spawning the PTY so `<taskId>::<tabId>` is reserved immediately. A refused or failed spawn rolls the row back, whereas `collision` (an existing live session already held the minted key) keeps the row because that session may belong to a real tab.
12. `tabEngineBase` (`tab-respawn.ts`) drops the task's `model` whenever a tab has its own `engineCommand` or `vendor`, because passing a model from another vendor (such as a Claude alias to Codex) kills the launch. `restoredTabLaunch` sets `live: false` and `promptIntent: { kind: "none" }` so a respawn resumes the conversation and never replays the original first prompt.
13. `deliverToExactTab` refuses a freeze-restored tab unless `--respawn` was passed explicitly, because a tab without a pinned conversation id replays its frozen command verbatim (including the original first prompt).
14. `reviveTab` (`tab-revive.ts`) seeds `tab-1` if a session exists without a persisted row (first start failed before the snapshot write), kills an ordinary dead corpse with `wait: true` before reopening, and treats a lost open race as a no-op so the winner's session stays untouched.
15. `replaceDeadTab` (`handoff-replace.ts`) requires positive evidence that the tab's session is dead or its engine exited into a bare shell, strips old conversation fields (`OLD_CONVERSATION`) and any stale `engineCommand` override before calling `reviveTab` with `awaitEngine: true`, and returns `undoReplace` so a failed brief delivery restores the dead tab for retry.
16. `closeHeadlessTerminalTab` (`runtime.ts`) checks `ownsBase` before killing the base PTY or its `::leaf-N` split leaves. A viewport tab (`ptyTask` with no `tabId`) borrows another task's session, so closing it must not kill the viewed task's base or splits.
17. `splitTab` (`tab-split.ts`), on `"reset"`, calls `killTaskSessions` with `wait: true` before spawning the replacement shell, or the dying session still holds the key.
18. `interruptSequenceFor` (`handlers-interrupt.ts`) returns only the engine's declared `interruptSequence` and refuses undeclared (`generic`) engines before opening the PTY host, because Esc and Ctrl-C mean opposite things across engines. `interruptMany` (`--group`/`--all`) interrupts only `running` tabs because sending Esc to an idle composer can trigger rewind.

### Liveness, activity, and `read-output` (`task-running.ts`, `activity-view.ts`, `engine-screen.ts`, `read-output.ts`, `read-output-page.ts`, `handlers-inspect.ts`, `runtime.ts`)

19. `hasLiveEngineTab` (`task-running.ts`) treats `tab-1` as an engine tab even when the snapshot is missing, identifies other tabs by either `kind: "engine"` (for custom wrappers) or `sessionArgvNamesEngine` (when the snapshot is lost), ignores `::leaf-N` split keys, and treats unknown `engineAlive` as running so a failed process walk never makes a live task look stopped.
20. `taskTabs`, `readLiveTaskIds` (`runtime.ts`), `peekTaskTerminal` (`engine-screen.ts`), and `handlePtyList` (`handler-helpers.ts`) return `null` (or `"host-unreachable"`) when the PTY host cannot be reached or `pty.list` fails, never `false` or `[]`. Cleanup loops would otherwise treat an unreachable host as nothing running and delete live worktrees.
21. `activityView` (`activity-view.ts`) overrides `idle` or `turn_complete` when `engineScreenError` finds a vendor-declared error row at the bottom of the canonical tab, and overrides `running` only when that error is the last line drawn. Without this, a turn that died without firing a hook reads as finished or stuck running.
22. `inspect` (`handlers-inspect.ts`) connects non-spawning to both the daemon and the PTY host, takes one `ps` snapshot (`parsePsSnapshot`) for all sessions, filters keys with `${taskId}::` so prefix-similar ids never collide, and reconciles `tabsSection` against live sessions so an unregistered live session is never invisible.
23. `readTaskOutput` (`read-output.ts`) pins every cursor to one source, session or incarnation, and tab, throwing `SOURCE_CHANGED` if the session changes or an append-only transcript shrinks rather than silently switching sources. On `auto`, a pinned session with zero messages falls back to the terminal so a trust or login prompt stays visible.
24. `clipStrings` (`read-output-page.ts`) clips on Unicode code points past `STRING_CLIP_CHARS` (16 KiB) after a fast UTF-16 length check so clipping never bisects a surrogate pair into `U+FFFD`. Both `buildHistoryPage` (`PAGE_BYTE_BUDGET`, 128 KiB) and `boundedTail` (`TERMINAL_TAIL_BYTES`) always keep at least one message or the final line so a single huge item never yields an empty page; `boundedTail` converts alt-screen escapes to rows and drops trailing blank lines before counting.
