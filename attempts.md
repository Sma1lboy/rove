# Failed optimization attempts

One entry per discarded attempt: date, target metric, approach, why it did not count.

## 2026-09-24 — idle.commit.root / idle.commit.sidebar / idle.frame (main 61fa570)

**Approach.** Stop the whole sidebar re-rendering every 2 s while idle. `SidebarTree`'s `setInterval(setBranchTick)` became `setInterval(pollRegistered)`: rows register their paths through a new `useRegisteredPoll` (`panes/sidebar/poll-registry.ts`) instead of effects keyed on `branchTick`. `branchTick` then bumps only when a background poller writes a changed value (a new `subscribeBackgroundPolls` in `tui/lib/background-poll.ts`). Tab rows showing a `Date.now()`-relative age label got their own shared 2 s clock (`useAgeClock`, same shape as `useSpinnerFrame`), because `activityAgeLabel` relied on the tick. Lint, typecheck, poller and `test/render/sidebar` tests all passed.

**Effect when it ran.** idle commits/frames went 10 → 0; switch.perOp.commit.sidebar 4 → 3.3; typing.perOp.commit.sidebar 0.37 → 0.07.

**Why it did not count.** `perf:measure` stopped completing reliably. It passed on main 4/4 tonight but on this change only 2/6 (1 of 2 even with the plain 2 s tick put back on top). The failure is a 45 s timeout in the typing phase. The perf-b shell shows a fresh `bash-5.2#` without the `PS1='B> '` set earlier, so the shell seems to have been respawned or replaced. The root cause was not found. Restoring the tick did not fix it, so the extra poll-landing re-renders or the registry timing are the suspects, or a latent race they expose around a new task's first tab. Note: `snapshotTabs` in `use-tabs-by-task.ts` does not depend on `tabsRevision`.

**Before retrying:** find out why perf-b's shell restarts (fixture daemon.log and pty-host log, kept past teardown). Don't retry the same diff blind.

**Update 2026-09-25.** The 09-24 typing-phase timeout was not caused by the attempt. It reproduces on unmodified main (4/9 runs passed). Root cause: `setPrompt` clicks the terminal and types right away, and the first key (`P`) can land on the sidebar before focus moves (`shift+p` pins the row). bash then runs `S1='A> '; clear`, and `waitForText` still passes on the echoed command. The fix is in PR #1133 (settle after the click, verify the prompt, retry). With that merged, the 09-24 poll-registry diff can be re-measured instead of being written off.

## 2026-09-27 — note, not a failed attempt (main 9e40475)

**Idle counts are 10 or 12 by window alignment, not by code.** The idle tick flushes one render-profile row every 2 s, and the idle window is `(start, end + 1000]`, 11 s long. So it catches 5 or 6 rows depending on phase. Main read 12, 12 and 10 tonight with no code change, and 09-23 read 12. A 10 → 12 "regression" on idle counts alone is this artefact. Re-measure before bisecting.

**Typing-phase timeout still hits unmodified main.** It failed 2 of 2 runs tonight. #1133 (harness settle and retry) is still unmerged, so tonight's numbers were taken with its `perf-measure.ts` applied locally.

**Landed tonight as PR #1144:** `useHostSessions` compared inside a `setState` updater. Returning `prev` still re-rendered the sidebar (commit plus frame) right after each branch tick. Idle commits/frames went 10–12 → 5.

## 2026-09-28 — notes (main 7effc65)

**Landed tonight as a PR from `perf/nightly-2026-09-28`:** the Files pane's `resolveBase` revalidated its cached base with `git rev-parse HEAD` on every task switch; a local worktree now reads HEAD from its git dir files. switch.perOp.spawns 2.6 → 1.6.

**Remaining per-switch spawn:** `git ls-files` from `listFiles` (the All tab wipes and re-lists on every worktree change). A per-worktree cache is not safe as-is: the fs watch only covers the shown worktree, so an away worktree's list can go stale. Needs an invalidation signal (e.g. `worktreeFingerprint` from kobe-daemon's worktree-probe, which misses untracked-file adds) before it is worth trying.

**Noise:** `golden.daemon-connect-replay-ms` read 32.1 once (7.9 baseline) and 9.5 on the re-run. `golden.mem-per-tab-mb` swings 4.8–9.6 across nights with no related change.

## 2026-10-04 — notes (main 02dddc8)

**Baseline moved:** switch.perOp.spawns 2.6 → 1.5 (the 09-28 Files-pane HEAD read landed); every other change within tolerance.

**Landed tonight as a PR from `perf/nightly-2026-10-04`:** a simpler take on the 09-24 idea. Rows poll from a shared clock store (`tui/lib/sidebar-poll-clock.ts`) instead of effects keyed on `branchTick`; `branchTick` bumps only on `subscribeBackgroundPolls` (a poller wrote a changed value). Age-label and row-token rows subscribe to the clock via `useClockTick`. idle commits/frames 6 → 0; typing.perOp.commit.sidebar 0.2 → 0. perf:measure completed 2/2 with it.

**Pre-existing on main:** `bun run lint` fails on `test/client/pty-child-probe.test.ts` formatting (fixed in the PR); render test "the Clone tab's parent dir walks the same way" fails on unmodified main.

## 2026-10-04 (second run) — notes (main 1bfc6c3)

**Baseline moved:** #1200 landed, so idle commits/frames went 6 → 0. Counters that never tick are left out of metrics.json, and `compare` read the absent side as "no data", so the drop showed with no ✓. The baseline now carries explicit zeros for those keys. The compare fix (absent phase counter = 0) is on `perf/nightly-2026-10-04-zero-counters`. The first run read boot.ready.ms 5328 (cold first run); the re-run read 2147.

**Landed tonight as a PR from `perf/nightly-2026-10-04b`:** the terminal body's inline ref callback (`Terminal.tsx`) re-attached on every render, and its `setBodyEl(null)` → `setBodyEl(el)` scheduled a second render after each one. It stays inline only until the first geometry measurement; after that it passes the stable setter. typing.perOp.commit.root/workspace 2 → 1; switch.perOp.commit.root 10.6 → 9.5. typing.echo.p50 read 142/148/150 on main and 158/153/142.5/152.5 with the change: overlapping, noise.

**Remaining:** the per-switch `git ls-files` (see 09-28). `engine.foregroundWalk` (`ps -A`) runs every 2 s while a terminal tab is shown, so it is the source of typing.perOp.spawns 0.2. It is not covered by idle (no tab is shown yet during the idle phase).

**Fixture:** after #1201 the visual fixture's PTY command repeats every `ROVE_*` variable twice (`e2e/visual-fixture.ts`). This is harmless, but it is leftover from the rename.

**Pre-existing on main:** render tests "the Clone tab's parent dir walks the same way" and "a multi-line paste is delivered as one paste, never as Enter" fail on unmodified main.

## 2026-10-05 — switch.perOp.commit.root / .workspace (main 2ce7dd3)

**Baseline moved:** #1202 (terminal ref) landed: switch.perOp.commit.root 10.6 → 9.2 and .workspace 10.6 → 8.8 (both ✓). The first run read boot.ready.ms 7323 (cold first run again); the re-run read 2869.

**Approach.** Fold the terminal pane's mount waterfall on each task switch. A temporary React DevTools-hook tracer (a `__REACT_DEVTOOLS_GLOBAL_HOOK__` installed before `@opentui/react` loads; it calls `injectIntoDevTools()` unconditionally) logged which hooks changed per commit. Per switch it showed about 9 commits, with the terminal ones in this order: bodyEl, then geomTick, then bodyRows/bodyGeometry, then `setPty`, then the `[pty]` effect's snapshot/cursor prime plus the paint grid's `setGrid`. The change did three things. It primed snapshot and cursor in the acquire effect, in the same commit as `setPty`. It created the `TerminalRowPainter` in the grid ref callback instead of from `grid` state. It skipped same-value `setExited` and `setCursor` calls in the `[pty]` effect, and same-value `setRecovery` calls, since `onRecovery` replays its current state on subscribe. Typecheck passed.

**Why it did not count.** With the tracer attached, the first switch went from 9 commits to 8 and workspace from 8.8 to 8.4. Without the tracer, two clean runs read root 9.1 and 9.2 and workspace 8.8 and 8.8: no drop. The tracer walks the whole fiber tree on every commit, so it slowed commits enough to split updates that React batches in a normal run. **Do not count commits with a per-commit tracer attached.** Check any tracer finding against a clean run before writing code. The diff is not kept. It is small to redo: `use-terminal-pty.ts` acquire effect, `use-terminal-paint.ts`, and `Terminal.tsx` recovery.

**Still seen in the trace, not tried:** two commits per switch that change no hook state. In them WorkspaceFrame, TerminalSession and StatusKeyHintBar re-render, which points to a context change (focus moving to the workspace). The Files pane also wipes its list and lists it again on every switch (`FileTree` list null → arr), the known `git ls-files` item from 09-28.

**Noise:** switch.shown.p50 read 496/545 on main and 456–483 with the change; boot.firstFrame.ms 670–918 across runs.

## 2026-10-06 — switch.perOp.commit.files / .root (main 7c50b64)

**No regression.** The first run read boot.firstFrame.ms 1304.5 and boot.ready.ms 5426 (cold first run again); the re-run read 570 and 2044, every metric within tolerance.

**Approach.** The Files pane (`FileTree.tsx`) wipes its state (`allFiles`, `changes`, cursor, expanded dirs, scope) in a `useEffect` keyed on `worktreePath`, so each switch commits once for the new path and again for the wipe. The change moved the wipe into render ("adjust state when a prop changes": a `shownPath` state compared during render), leaving the effect to refetch only.

**Why it did not count.** It went the wrong way. switch.perOp.commit.files read 5.9 and 6.2 (5.2 on main tonight and in the baseline); root 9.5/9.8 vs 9.2, frame 4.0/4.6 vs 4.0. Not investigated further. A guess: the effect's wipe was already batched into a commit that happens anyway (e.g. with the terminal's mount waterfall), and the render-phase reset makes the first commit render the empty pane and the list arrive as a separate commit. Check with a clean-run count of which commits touch `files` before retrying anything in this effect.

**Spawn breakdown per switch (unchanged):** 0.8 `git ls-files` (Files pane All tab, 09-28 item) plus about 0.5 `ps -A` from the 2 s `engine.foregroundWalk` that lands in the window. `resolveBase`'s `git symbolic-ref` / `rev-parse` run only on each worktree's first show.

## 2026-10-07 — notes (main c8f2cca)

**No regression.** Run 1 read boot.firstFrame.ms 1062 / boot.ready.ms 4675 (cold first run again); run 2 flagged golden.cli-startup-ms 74.5 and golden.vt-1mb-parse-ms 183.2 (machine noise, different metrics each run); run 3 was clean.

**Landed tonight as a PR from `perf/nightly-2026-10-07`:** typing.perOp.frame 2.07 → 1. `terminalFrameScheduler` flushes PTY rows inside a frame callback, and every `requestRender` from that commit (React `resetAfterCommit`, the row painter's text updates) hit OpenTUI's `rendering` branch and set `immediateRerenderRequested`, so each write drew a second, identical frame. The flush now stubs `renderer.requestRender` for its duration. Layout and lifecycle passes run in `root.render` after frame callbacks, so the current frame is complete.

**Trap for render tests:** an auto-sized `<text>` that grows re-lays out during `root.render` and legitimately requests one more frame; a frame-count test needs a fixed-size text.

**Sandbox:** the harness pins a newer Playwright than the root (headless shell rev 1228, root 1194); the shim needs both revision dirs.

**Pre-existing on main:** `bun test test/render` is flaky on unmodified main (9 failures tonight, a different set per run besides the two known ones).

**Follow-up on PR #1220 (owner commit 4bf7a3c):** stubbing `requestRender` during the flush also swallowed the request of any refresh that re-schedules itself inside the batch (an open synchronized update defers its paint), so that frame never came. Fixed by calling `requestRender()` after restoring it when `pending` is non-empty. Lesson: when suppressing a side effect for a scope, check what inside that scope re-enters the same scheduler.

## 2026-10-08 — notes (main 22dffd7)

**No regression.** All three runs on main flagged timings only (boot.*, golden.cli-startup-ms, golden.vt-1mb-parse-ms, switch.shown.p50), a different set each run, with every count unchanged. golden on c8f2cca (last night's main) read the same on this machine: cli-startup 70.8–83.7, vt-1mb-parse 179–233 vs 105 in the baseline. The sandbox was slow tonight, so the code did not regress. Baseline not moved (typing.perOp.frame 2.07 → 1.07 is #1220, a drop of exactly 1, so it is not past tolerance).

**Landed tonight as a PR from `perf/nightly-2026-10-08`:** the Files pane starts a worktree's All list from its last listing (4-entry LRU, `tui/panes/filetree/file-list-cache.ts`) instead of null, so the unchanged `git ls-files` result no longer commits. switch.perOp.commit.files 5.2 → 4.7 / 4.5 (main 5.3 tonight); root unchanged (that commit was already batched with others). The spawn count does not change: the refetch still runs.

**Considered, not tried: gating the 2 s `ps -A` walk on PTY output.** An engine can't start or exit in a shell without output, so walks could be skipped while every probed PTY is quiet. Two blockers: subscribing to `onData` clears `unwatchedSince` and keeps hidden emulators refreshing (it defeats parking), and `setAuxPids` feeds every host session (`pty.list`) into the walk, which has no output signal. Local PTYs could use `lastOutputAtMs()`. For aux sessions, the host's `pty.list` would need a per-session output offset or timestamp first.

## 2026-10-11 — switch.perOp.commit.root / .workspace (main 23c1cf9)

**No regression.** Run 1 read boot.firstFrame.ms 1277.8 and boot.ready.ms 4437 (cold first run again); run 2 was clean, with typing.perOp.frame 2.07 → 1 as the only change past tolerance (✓, #1220). **Baseline moved** to run 2's metrics. Counters that did not tick are kept as explicit zeros.

**Where a switch's host renders come from.** A temporary per-render identity check on `WorkspaceRoot`'s hook values (cheap, it does not walk the fiber tree) shows 3 host renders per switch: (1) `selectedId`; (2) about 10 ms later, a `kv` identity change from `writeInboxVisit` ("inboxVisits"), called from `TerminalTabs`' `[state.activeId]` effect via `onTabVisited` → `resolveVisited`. `notif` changes identity in the same render. (3) The daemon's `tasks`/`activeTaskId` echo of `setActiveTask`. The other ~6 root commits per switch happen below the host (the terminal mount waterfall, see 10-05).

**Approach.** Write the visit synchronously in `selectTask` (a new `onSelected` callback on `useWorkspaceSelection`, using `activeTabIdFor(id)`), so it batches with `setSelectedId`. The effect's later write then hits the "already on top" skip.

**Why it did not count.** At the host level it batched: `kv` and `selectedId` changed in the same render. But switch.perOp.commit.root went 9.5 → 10.7 on 2 of 2 runs, with workspace 9.0 → 9.6/9.8, files 4.5 → 5.9/6.0 and sidebar 3.3 → 3.8. The effect-time KV write was evidently already folded into a commit that happens anyway, likely the terminal waterfall. Moving the KV rebuild into the selection commit makes every KV consumer render there, and that commit seems to split the work that follows. The design also had a flaw: callers that run `selectTask(id)` and then `requestTabActivation(id, tab)` (inbox `openItem`/`openTask`) would record a visit for the old tab. Not kept.

**Lesson:** an extra host render is not always an extra commit. Count commits on a clean run before moving a state write earlier.

**Still open:** every `kv.set` rebuilds the KV context, so all `useKV` consumers re-render, `notif` included. `kv-core.set` also makes a new snapshot when the value is unchanged (`Object.is`). That does not matter for `inboxVisits`, which always changes on an A↔B switch.

## 2026-10-12 — notes (main b33df5e)

**No regression.** Run 1 read boot.firstFrame.ms 1492 / boot.ready.ms 5688 (cold first run again). Run 2 flagged only golden.vt-1mb-parse-ms 92.2 → 138.8. `perf:golden --fast` alternated on 23c1cf9 (last night's main) and b33df5e read 120/129.6/143.2/145.5 vs 182.3/152.7/162.6/153.5. The ranges overlap, and the 4 commits since then touch only sidebar menu/i18n code (no VT, no lockfile), so this is machine noise. Baseline not moved.

**Per-switch commit anatomy (clean, cheap trace: a host-hook identity diff plus a Profiler `onRender` log to a file; counts matched an untraced run).** About 10 root commits per switch: (1) `selectedId`, a full tree render of about 7 ms; (2) a nested update in the same pass, which also carried the `inboxVisits` KV write (`kv`, `notif` and `inbox.availableItems` identities changed, so the host re-rendered); (3) workspace nested-update with 0 ms; (4) the daemon's `tasks`/`activeTaskId` echo, a full render; (5–10) the terminal mount waterfall, in workspace only. Pane focus does not flip during perf switches: the row click keeps workspace focus.

**Landed tonight as PR #1237 (`perf/nightly-2026-10-12`):** `writeInboxVisit` uses a new `kv.setQuiet` (persist and `get`, no snapshot notify). Only the Inbox dialog reads the log, when it opens. switch.perOp.stateNotify 4.4 → 3.4/3.7/3.6, stateListener 6.4 → 5.4–5.9, host renders per switch 3 → 2, and commit (2)'s root time 5.75 → 2.36 ms. **Commit counts did not drop:** commit (2) still happens without the KV write, because sidebar and files run their own nested update right after a selection. Find that setState next (likely the sidebar cursor following `selectedId` and the Files pane's `worktreePath` effect; see 10-06 before touching the latter).

**Unmemoized hook returns:** `sidebarWidth`, `pages` and `banner` change identity on every host render. That is harmless unless they reach a memoized child, but check this before trying `React.memo` on panes.

## 2026-10-13 — notes (main cc3c2e5)

**No regression.** Run 1 read boot.firstFrame.ms 1047 / boot.ready.ms 3671 and golden.cli-startup-ms 73.1 / vt-1mb-parse-ms 182.1 (cold first run plus machine noise again); run 2 was clean. #1237 landed: switch.perOp.stateNotify 4.5 → 3.3–3.7, stateListener 6.7 → 5.3–5.9, a drop below tolerance in run 2, so the baseline was not moved.

**Tracer that does not perturb batching:** wrap the React dispatcher (`__CLIENT_INTERNALS_…`.H setter; a proxy whose `useState`/`useReducer` return a WeakMap-cached wrapped setter that logs a short stack), plus a Profiler `onRender` log with phase. Counts matched an untraced run. It names the exact setState line behind each commit.

**Landed tonight as a PR from `perf/nightly-2026-10-13`:** commit (2) per switch, the nested update, gets its sidebar part from `SidebarTree`'s follow effect: the click sets the cursor to the worktree row, then the effect moves it to the active tab row. The active-row edge is now followed during render. switch.perOp.commit.sidebar 3.3 → 2.2 / 2.1; root/workspace/files unchanged (the nested commit still happens).

**What else is in that nested commit** (all passive effects after the selection commit): `use-terminal-pty.ts` 101–106/147 (acquire), `Terminal.tsx:294`, `TerminalSplit.tsx:105`, `title-subscriptions.ts:130`, `use-turn-polls.ts` 78/88/166, `notifications.tsx:103` via `TerminalTabs.tsx:248`, and the FileTree wipe `FileTree.tsx` 155–161 + 119. Removing the commit needs all of them gone; see 10-05 and 10-06 before touching terminal or FileTree.

## 2026-10-14 — notes (main 5f277b5)

**No regression.** Run 1 flagged only golden.cli-startup-ms 46.2 → 81.7 (machine noise, as on 10-07/10-08/10-13); run 2 was clean. #1251 landed: switch.perOp.commit.sidebar 3.3 → 2.3–2.6, a drop of 1 at most, so it is not past tolerance and the baseline was not moved.

**Where the Files pane's renders come from (temporary per-render state/prop diff in `FileTree`, written to a file; it does not walk the fiber tree).** On main, one perf run gave 71 FileTree renders. 25 changed only the five callback props, because the host passed inline lambdas and the unstable `editor.*`/`toggleZen`. 16 changed nothing: a context of `HostFilesPane`/`FileTree`, or a parent render with the same props. 13 were `worktreePath` and 11 were the wipe effect's `allFiles,expandedDirs`.

**Landed tonight as a PR from `perf/nightly-2026-10-14`:** `HostFilesPane` is `memo`'d, its callbacks come through `useFilesPaneActions` (stable wrappers over `useLatest`), and its `RenderProfiler` moved inside the memo boundary. A Profiler that is a child of a re-rendering host always ticks, even when everything below it bails out. switch.perOp.commit.files 4.7 → 3.0 (3 of 3 runs), FileTree renders per run 71 → 43, root/workspace unchanged.

**Left in Files per switch:** `worktreePath` (1), the wipe effect (1), plus about 1 empty render (a context). The 10-06 note covers the wipe.

## 2026-10-15 — switch.perOp.commit.root / .workspace (main 377ec26)

**No regression.** Run 1 read boot.firstFrame.ms 1074.7, boot.ready.ms 4261 and golden.cli-startup-ms 97.1 (cold first run plus machine noise again). Run 2 changed only switch.perOp.commit.sidebar 3.3 → 2.1 and stateListener 6.7 → 5.6, both ✓ (#1237 and #1251). **Baseline moved** to run 2, with the three untouched typing counters kept as explicit zeros. #1255 (Files pane memo, 10-14) is still open, so Files was left alone tonight.

**Tracer fix.** The 10-13 dispatcher proxy has to skip values that are already proxies. React saves `H` and restores it, so the setter receives the proxy back. Without the skip it nests a new proxy on every restore, and each setState is logged N times (it read 12 `setCursor` per key). Keep a `WeakSet` of proxies. A Profiler `onRender` line written into the same file (phase plus actualDuration) shows which setState batch became which commit. Wrapping `useSyncExternalStore`'s subscribe callback shows store notifies.

**Per-switch commit anatomy (clean trace, root 9.0–9.6, untraced 9.5).** (1) click selection, about 4 ms; (2) nested: the big passive-effect pass, see 10-13; (3) nested, **0.00 ms**; (4) the daemon echo (`remote-orchestrator-events.ts:108/128` notifies), about 2.5 ms; (5) nested, 0.00–0.09 ms; (6) `geomTick` from the body's layout `onResize` (`use-terminal-geometry.ts:41`); (7) the geometry effect (`setBodyRows`/`setBodyGeometry`); (8) acquire `setPty`; (9) the `[pty]` effect prime plus the first publish. Commits 6–9 are one chain, because each remounted Terminal measures its body from scratch before it acquires.

**Typing:** exactly one publish → `setSnapshot`/`setCursor` → commit per key. That is the paint path (React state → painter, `flushSync` in the frame scheduler), so typing.perOp.commit.root = 1 is the floor without a terminal rewrite.

**Approach.** Commit (3) followed `keyboard-hints.tsx:84` (`useStatusKeyHintItems`' effect) calling `setSnapshot(prev => … ? prev : next)` twice. That effect re-runs because about 12 `bumpStackVersion` calls per switch come from `useBindings` mount and unmount in the remounted terminal tree. The change compared the snapshot against a ref and skipped `setSnapshot` when nothing changed.

**Why it did not count.** The hint calls disappeared from the trace, but the 0.00 commit (3) stayed, so it has a second source that the setState, external-store and mismatch traces don't show. Clean runs read root 10.0 and 10.3, workspace 9.3 and 9.4 (baseline 9.5 / 9.1): no drop. Not kept.

**Next candidates.** (a) Find commit (3)'s real source. A setState from a layout effect, a ref callback or a class component is not traced. Try also wrapping `useLayoutEffect`/`useInsertionEffect` bodies, or log `scheduleUpdateOnFiber` from a patched reconciler copy. (b) Fold commits 6–7: seed the first geometry measurement from the outgoing Terminal's last body size when the layout key is unchanged. Read `use-terminal-geometry.ts`'s header (inline ref, 0x0 first attach) and 10-05 first. (c) Reduce `bumpStackVersion` churn (one bump per effect flush instead of per registration).

## 2026-10-16 — notes (main 0c4d57a)

**No regression.** Run 1 was clean on every count. Timings moved within tolerance (boot.firstFrame.ms 935). Over the three main runs tonight, root read 9.7/9.9/10.0 and workspace 9.3/9.3/9.3. The baseline was not moved. #1255 (Files memo) is still open, so Files was left alone.

**Landed tonight as a PR from `perf/nightly-2026-10-16`:** candidate (b) from 10-15, in a simpler form. `bumpGeomTick` (the body box's `onSizeChange`) now measures `bodyEl` itself, through a ref mirrored by `setBodyEl`, so `geomTick` and `bodyRows`/`bodyGeometry` land in one batch. The passive effect still measures on attach and on `dims`, and its re-run after the tick sets equal values and bails. This folds commits 6–7 of the 10-15 anatomy. switch.perOp.commit.workspace 9.3 → 8.3/8.7/8.4/8.3 and root 9.7–10.0 → 8.8/9.4/8.8/8.8 over 4 runs. Frame, spawns and timings are unchanged.

**Pre-existing on main (unchanged):** the render tests "the Clone tab's parent dir walks the same way" and "a multi-line paste is delivered as one paste" still fail. Run 1 of the change flagged golden.cli-startup-ms 69.6 (machine noise, as on earlier nights).

**Sandbox:** the harness Playwright asks for headless shell rev 1228 at `chrome-headless-shell-linux64/`; the root asks for 1194 at `chrome-linux/`. The shim needs both.

**Next:** the acquire `setPty` commit (8) still follows the measuring commit. Folding it would mean acquiring in a layout effect or in the measure callback itself. Read the `use-terminal-geometry.ts` header first: the PTY must boot at its real size.

## 2026-10-17 — switch.perOp.commit.root / .workspace (main eb06f85)

**No regression.** Run 1 was clean; the only changes past tolerance were ✓: switch.perOp.commit.files 4.8 → 3 (#1255 landed) and golden.vt-1mb-parse-ms 126.1 → 58.1. **Baseline moved** to run 1, with the four never-ticking typing counters as explicit zeros and vt-1mb-parse kept at 126.1: it has read 92–233 on this sandbox across nights, and a 58 baseline would flag noise every night. #1284 (geomTick fold, 10-16) is still open, so terminal geometry was left alone.

**Approach.** Candidate (c) from 10-15, as a subscription instead of a coalesced bump. `useStatusKeyHintItems` stopped reading `useBindingStackVersion()` (a `useSyncExternalStore`, so every `bumpStackVersion` re-rendered the footer, about 12 per switch). Its effect instead subscribes to the stack through a new `subscribeBindingStack` and re-runs the compare-and-set `setSnapshot`, so the footer renders only when the hint tokens change. Typecheck and the three status-hint render tests passed.

**Why it did not count.** Two clean runs read root 9.6/9.3, workspace 9.4/9.2, frame 4.2/3.7 against 9.5/9.5/4.2 on main tonight: noise. The footer's store-driven renders were already batched into commits that happen anyway (the passive-effect flush), so commit (3)/(5)'s 0.00 ms source is not the footer's store subscription either. The diff is small to redo (keymap.ts `subscribeBindingStack`, keyboard-hints.tsx effect) if a later change needs footer renders down for its own reasons.

**Next:** for commit (3), the setState, external-store and footer-subscription traces are now all ruled out; try logging `scheduleUpdateOnFiber` from a patched reconciler copy (10-15 candidate (a)).

## 2026-10-18 — notes, no attempt landed (main 2bbe18a)

**No regression.** All three runs exited 1 on timings only, and every count stayed within tolerance (switch.perOp.commit.root 9.8, workspace 9.8, sidebar 2.8, files 3, idle all 0). The timings swung run to run: golden.vt-1mb-parse-ms read 684.6, 460.9 and 1624.6 (baseline 126.1), and boot.ready.ms read 46598, 25616 and 15296. `perf-golden --fast` alternated between eb06f85 (last night's main) and 2bbe18a read vt-1mb 548.8/446.1 vs 726.4/112.8 and cli-startup 231–386 for both. That is machine noise, not code: the only commits since then are #1287 (routine DST) and #1288 (sidebar re-run checks). Baseline not moved. Tonight's history line is run 3.

**Sandbox:** the shell exports `BUN_OPTIONS=--smol`. Run 3 was taken with it unset. Check whether earlier nights had it set before comparing nights. Fixture `pty-host` processes also outlived teardown (two were left running after runs 1 and 2) and were killed before run 3.

**Tried, not done:** candidate (a) from 10-15 (log `scheduleUpdateOnFiber` from a patched react-reconciler in `node_modules/.bun/react-reconciler@0.33.0…/cjs`). The sandbox permission policy blocks editing `node_modules`. Next time, copy the reconciler into a scratch dir and point the import at it through a bun `--preload` plugin, or ask the owner. #1284 (geomTick fold) is still open, so terminal geometry was left alone. The `git ls-files` per switch is still blocked by the 09-28 invalidation problem (`--others` lists untracked files, so the index mtime is not enough).

## 2026-10-19 — notes (main 8c67638)

**No regression.** Run 1 exited 0, every count within tolerance (root 9.1, workspace 9.1, files 3, frame 3.6, spawns 1.5, idle 0). Taken with `BUN_OPTIONS` unset. Baseline not moved.

**Landed tonight as a PR from `perf/nightly-2026-10-19`:** the 09-28 per-switch `git ls-files`, unblocked with the fs watch as the invalidation signal. `file-list-cache.ts` keeps each LRU entry's recursive watch alive (one shared watch per path via `subscribeWorktreeEvents` in `pane-core.ts`, so the shown worktree is not watched twice). A list fetched once that watch has been armed ≥1 s (FSEvents arms async), with no event while the fetch ran or since, is fresh; the worktree-change effect then seeds it and skips the refetch. Remote worktrees and `ROVE_FILETREE_WATCH=0` are never fresh. switch.perOp.spawns 1.5 → 0.7 (2 of 2 runs; `ls-files` per run 12 → 4), commits/frames/timings unchanged. The remaining 0.7 is ~0.5 `ps -A` (2 s foregroundWalk) plus the first two re-lists before each watch settles.

**Blind spots it shares with the pane's existing watch:** `.git/` and `node_modules/` events are filtered, so an index-only change (`git rm --cached`, `git add -f` of an ignored file) leaves a fresh list stale until an event or `r`.

**Update 2026-10-19 (owner commit fc7f1d3 on the PR):** the skip was reverted. Owner's ruling: worktree fs events cannot prove a listing fresh, because `git ls-files --cached --others --exclude-standard` also depends on the git index and on exclude sources outside the worktree (`.git/info/exclude`, `core.excludesFile`, a linked worktree's common git dir). Switching back now always re-lists, and real-Git switch-back regressions pin index and exclude changes for main and linked worktrees. **Do not retry fs-watch freshness for `ls-files`.** Any future skip needs a signal that covers the index and every exclude source (e.g. index + exclude file mtimes plus the watch), and must pass those regressions.

**Closed 2026-10-19:** the owner closed #1291 unmerged. With the skip gone, the shared-watcher refactor alone was not worth +138 lines without a measured gain. Owner direction for a retry: keep the cache and invalidate it on index/exclude changes, rather than dropping the cache. Don't open a refactor-only PR without a measured gain.

## 2026-10-20 — switch.perOp.commit.root / .workspace (main 628a582)

**No regression.** Both main runs exited 1 on timings only (golden.cli-startup-ms 87.2/76.8, switch.shown.p50.ms 552/486, typing.echo.p50.ms 170/172; run 1 also boot.* cold). One `perf:measure` of 8c67638 (last night's main) on this machine read switch.shown 651, typing.echo 201 and cli-startup 71.4, and `perf:golden --fast` alternated between the two read cli-startup 64–79 vs 68–82. Machine noise, not code. The counts improved: switch.perOp.commit.files 3 → 0 (#1294 makes zen the default, so the Files pane is not mounted in the fixture), root/workspace 9.5 → 8.2/8.3 (#1284 geomTick fold landed). The baseline was not moved because the run also had ✗ timings. **Note for later nights:** with zen the default, commit.files now reads 0, and the baseline's 3 will show ✓ until it moves.

**Sandbox:** the harness Playwright now asks for headless shell rev 1228 at `chrome-headless-shell-linux64/` (as on 10-16); the root asks for 1194. The shim needs both, and the 1228 dir needs an `INSTALLATION_COMPLETE` marker. `BUN_OPTIONS=--smol` was exported again; every run tonight unset it. `pkill -f pty-host` inside a compound command kills its own shell (exit 144), so run it on its own.

**Approach.** Fold commit (9) of the 10-15 anatomy (the `[pty]` effect prime) into the acquire commit (8). The acquire effect in `use-terminal-pty.ts` called a shared `prime(handle)` (capture/captureWindow/captureWrapped/captureCursor) in the same batch as `setPty`. The `[pty]` effect's re-prime and `onData`'s immediate callback then set the same cached identities (`XtermTaskPty.capture()` returns `this.snapshot`) and bail. Lint, typecheck and the terminal render tests passed.

**Why it did not count.** Two runs read root 8.2/8.1 and workspace 8.2/8.1 against 8.3/8.2 on main tonight, with frames 4.0/4.0 vs 4.3/3.9 and paintRow 47 throughout: noise. So on a switch back to a live hosted PTY the prime was not a commit of its own. It was probably already batched with the `[pty]` effect's `setExited` and `onData` callback in the passive flush that follows commit 8, or it bailed. Not kept.

**Lesson:** the commits after the measure commit are not simply one setState each. Before folding the next one (the `setPty` acquire commit itself), trace it with the 10-15 dispatcher proxy.

## 2026-10-21 — notes (main 79a8f9f)

**No regression.** All three main runs exited 1 on golden.cli-startup-ms only (57.6/54.1, baseline 35.5, the series minimum). A direct A/B of `bun src/cli/rove.ts --version` between 628a582 (last night's main) and 79a8f9f read 43–61 vs 43–70 ms. Machine noise. Every count stayed within tolerance or improved (commit.root/workspace 8.2, files 0, spawns 0.5). The baseline was not moved because the runs also had a ✗ timing. Tonight's history line is main run 2.

**Landed tonight as PR #1325 (`perf/nightly-2026-10-21`):** the switch/typing spawns were all `engine.foregroundWalk`. The TUI's live-engine store ran `ps -A` every 2 s while any PTY existed. On Linux it now uses `descendantSnapshot` (`src/engine/proc-descendants.ts`), which walks only the anchors' subtrees via `/proc/<pid>/task/*/children` and `cmdline`. It falls back to `ps` off Linux, without CONFIG_PROC_CHILDREN, or on any read error. switch.perOp.spawns 0.5 → 0.1 and typing.perOp.spawns 0.2 → 0 (3 of 3 runs). The 0.1 left is a one-off daemon `ps`. Commits and frames are unchanged. typing.echo read 149–152 against main's 143–148, inside tolerance. The rows hold descendants only, so the change must never reach ancestry callers (`hasAncestor`).

**Sandbox:** pre-pr has 10 failures here that are pre-existing on main. Nine are unit tests in `worktree-remove-partial`, `land` and `layout-migration`, which fail because the sandbox runs as root. The tenth is behavior `pure-tui-live-tab-title`, where the PTY host never sees the OSC title. In vitest (Node), `Bun.spawn` is undefined, so tests that call `psSnapshot` directly fail; use `execFileSync("ps")`. `BUN_OPTIONS=--smol` was exported again and unset for every run.

## 2026-10-22 — regression, fixed (main f0b0fcb)

**Regression, reproduced twice:** switch.perOp.stateListener 5.7 → 10.0/10.3 (✗), with commit.root 8.2 → 10.3, workspace 8.2 → 9.3, sidebar 2.2 → 3.3 (inside tolerance). golden.cli-startup-ms also flagged (57/70.5), the usual machine noise. **Bisected** over 50 commits from 79a8f9f: fe35a61 good (5.9), 74650eb bad (10.0) — #1353, daemon-owned tabs.

**Cause:** every `TerminalTabs` mount calls `ensureTabReservation` and every unmount `releaseTabReservation`, so each switch re-reserves. The `tabs.reserve` reply calls `publish(taskId)`, which builds a new `TabsState` object (same `tabs` array, activeId, nextOrdinal) and bumps `tabsRevision`, waking its five readers (TerminalTabs, sidebar `useTabsByTask`, inbox pane, inbox host, show-workspace) and costing ~2 commits.

**Fix, PR #1384 (`perf/nightly-2026-10-22`):** `publish()` returns the shown state when `tabs`/`activeId`/`nextOrdinal`/`reopenAs` are identical. Two runs: stateListener 6.3/6.3, root 8.5/8.5, workspace 7.5/7.5 (below the pre-regression 8.3), sidebar 2.4/2.3; frames and timings unchanged. A `tabs-sync.test.ts` case pins it. No separate optimization tonight (regression night). Baseline not moved: the run had ✗ entries. Tonight's history line is main run 2.

**Sandbox:** the harness Playwright now asks for headless shell rev 1194 at `chrome-linux/` (same as the root); the 1228 shim was kept too. `BUN_OPTIONS=--smol` exported again and unset for every run. A leftover fixture `pty-host` survived run 1; killing it was blocked by the sandbox policy, and run 2 read the same counts anyway.

## 2026-10-23 — regression, fixed (main 10b6ad5)

**Regression, reproduced twice:** switch.perOp.frame 4.2 → 7.0/6.8, commit.root 9.5 → 11.1/10.8, sidebar 2.4 → 4.0/3.8, stateNotify 3.6 → 10.4/10.4, stateListener 5.8 → 11.5/10.6 (all ✗). golden.cli-startup-ms flagged too (81/72, usual noise). **Bisected** by direct measure: 437a8b4 good (frame 4, root 8, notify 3), 115f663 bad (6.8 / 10.8 / 8.4) — #1390, the daemon `state` channel.

**Cause:** each switch writes `lastActive.taskId` (orchestrator, `patchStateFile`) and `inboxVisits` (kv `setQuiet`). The daemon's state watcher pushes state.json back; `kv.follow` → `merge` saw both keys differ from the snapshot (quiet keys never live in the snapshot; lastActive is never written through kv) and called `store.set`, waking every kv subscriber: ~2.7 extra commits and frames per switch. Each push also notifies two raw `state` cells (main orchestrator subscribes to all channels, 0 listeners; UiPrefsSync, 1).

**Fix, PR #1400 (`perf/nightly-2026-10-23`):** the push omits `lastActive.taskId` (`isUnpublishedStateKey` in state-watcher.ts; follow keeps its local copy), and `follow` (not `reload`, whose test pins snapshot = file) absorbs flushed quiet keys into the quiet map without a snapshot change. Two runs: frame 4.3/4.1, root 8.4/8.1, workspace 7.4/7.1, sidebar 2.3/2.0, stateNotify 7.5/7.0, stateListener 9.4/8.0. Timings unchanged. No separate optimization (regression night). Baseline not moved.

**Left over (owner's call, not fixed):** stateNotify stays ~7 vs 3. ~2.4/switch is #1394's `MachineFeed.tasksAcc` forwarding every local `task.snapshot` (before, zero machines returned the local cell itself); ~2.5 is the raw `state` cell pair per `inboxVisits` push. Neither causes commits or frames. Folding the feed forward back means a derived ReadableState (subscribe to local + remote, memoized get).

**Sandbox:** harness Playwright asks for headless shell rev 1228 again (`chrome-headless-shell-linux64/` + `INSTALLATION_COMPLETE`); 1194 is a plain dir symlink. Render suite has 6–8 timing flakes on main under full load (toast/delete tests); they pass in isolation.

**Update 2026-10-23 (owner commit c621dba on #1400):** absorbing *every* flushed quiet value silently was wrong: an open Inbox reads `inboxVisits` while rendering, so a changed visit from another window must repaint it. The owner's fix keeps only identical echoes silent and notifies on any changed remote value (even one equal to the old snapshot). **Lesson:** `setQuiet` means "my own writes need no render", not "no render reads this key". Suppress echoes by value equality, never by key.

## 2026-10-24 — notes (main 10016c7)

**No regression.** Both main runs exited 1. golden.cli-startup-ms read 83.9/81.7, switch.shown 570/530 and typing.echo 175/162; run 1 also had cold boot.* timings. That is the usual machine noise. switch.perOp.stateNotify 7.3/7.0 and stateListener 9.1/8.0 also flagged, but those are the known leftover from 10-23, the same as #1400's post-fix 7.0–7.5 / 8.0–9.4. Counts otherwise held or improved: root 8.7/8.2, workspace 7.7/7.2, sidebar 2.4/2.1, frame 4.4/4.0, spawns 0.7/0.5, idle 0. No open `perf:` issues. Baseline not moved because of the ✗ entries. Tonight's history line is main run 2.

**Landed tonight as PR #1410 (`perf/nightly-2026-10-24`):** the first half of the 10-23 leftover. `MachineFeed.tasksSignal` is now a derived ReadableState: it subscribes to the local tasks cell and a `remoteTasksAcc` (null while no machine is registered), and the merge is memoized on (local, remote) identity. With zero machines it returns the local array itself. stateNotify 7.3/7.0 → 5/5, stateListener 9.1/8.0 → 6/6 (2 of 2 runs). Commits, frames and timings are unchanged; switch.shown read 426/483. What remains of stateNotify above the 3.6 baseline is the raw `state` cell pair per `inboxVisits` push (main orchestrator 0 listeners, UiPrefsSync 1). The 10-23 lesson applies there: suppress echoes by value, not by key.

**Sandbox:** harness Playwright asks for headless shell rev 1228 at `chrome-headless-shell-linux64/`. The sandbox now ships `chromium_headless_shell-1243` in that layout, so dir symlinks (1228, 1194 → 1243) were enough. `BUN_OPTIONS=--smol` was unset for every run.

**Update 2026-10-24:** #1410 merged. Tomorrow's main should read switch.perOp.stateNotify ~5 / stateListener ~6.

## 2026-10-25 — notes (main 9dea966)

**No regression.** Both main runs exited 1 on timings only: run 1 boot.firstFrame.ms 1328.6 (cold first run; run 2 read 580), golden.cli-startup-ms 76.5/69.8, golden.vt-1mb-parse-ms 196.1 (run 1 only), switch.shown 524/543, typing.echo 159/171. That is the usual band of the last nights. Counts held or improved: root 8/8, workspace 7/7, sidebar 2, frame 4, spawns 0.5, idle 0. #1410 landed and went past the expected numbers: stateNotify 7 → 3 and stateListener 8 → 2 (✓ against the 3.6 / 5.8 baseline). No open `perf:` issues. Baseline not moved because of the ✗ timings. Tonight's history line is main run 2.

**Per-switch notify anatomy (temporary trace: `createStateCell.set` ticked a counter keyed by debug label, listener count and a 3-frame stack).** 3 per switch in the TUI: `orchestrator.active-task` (1 listener) and the raw `state` cell twice, once on UiPrefsSync's connection (1 listener, `kv.follow`) and once on the main gui orchestrator with **0 listeners**. The daemon's own `setActiveTask` cell notifies with 0 listeners too, but that is the daemon process, not counted per switch.

**Landed tonight as PR #1422 (`perf/nightly-2026-10-25`):** `startWorkspaceHost` subscribes the main gui orchestrator to `CHANNEL_NAMES` minus `state`. Only UiPrefsSync's connection reads `state`. switch.perOp.stateNotify 3 → 2/2.1 (2 of 2 runs). Commits, frames and timings unchanged (switch.shown 475/471, typing.echo 162/169). This also drops one shared-state push (the whole state.json) per switch on the main socket. What is left is floor: active-task plus the one followed `state` push per quiet visit-log flush.

**Still open:** #1325 (the Linux `/proc` live-engine walk, 10-21) is unmerged, so switch.perOp.spawns is still 0.5 (17 `ps -A` per run, all `engine.foregroundWalk` every 2 s). Don't redo it; it is waiting on the owner.

**Sandbox:** harness Playwright asks for headless shell rev 1228 at `chrome-headless-shell-linux64/`. The sandbox ships 1243 in that layout, so a dir of symlinks plus 1228/1194 → 1243 dir symlinks were enough. `BUN_OPTIONS=--smol` was exported again and unset for every run.

**Update 2026-10-25:** #1422 merged. Tomorrow's main should read switch.perOp.stateNotify ~2.

## 2026-10-26 — notes (main 1281c8d)

**No regression.** Both main runs exited 1 on timings only: golden.cli-startup-ms 72.5/73.5, typing.echo 177/172, plus run 1's cold boot.firstFrame.ms 1313 and switch.shown 487. Same band as the last nights. #1422 landed: switch.perOp.stateNotify 3 → 2 (stateListener 2). Counts otherwise held: root 8.4/8.1, workspace 7.4/7.1, sidebar 2, frame 4.1, spawns 0.5, idle 0. No open `perf:` issues. Baseline not moved because of the ✗ timings. Tonight's history line is main run 2.

**Per-switch overlay anatomy (temporary trace logging which `useTerminalPaint` deps changed).** 5 overlay passes per switch: mount (rows 0), then `visibleRows` changed three times while still empty (one with `cols` 80 → real), then the primed snapshot plus cursor. The three empty ones were only `snapshot.slice` returning a fresh `[]` as `bodyRows`/snapshot identity settled.

**Landed tonight as a PR from `perf/nightly-2026-10-26`:** `Terminal.tsx` returns a shared `NO_ROWS` when the viewport slice is empty. switch.perOp.overlay 5 → 3 (2 of 2 runs). Commits, frames, paintRow and timings unchanged (switch.shown 469/466, typing.echo 152/172). The remaining 3 are mount, the `cols` change and the first data; the `cols` one could fold only if the remount knew its geometry up front (see the 10-15/10-16 geometry notes).

**Sandbox:** Playwright asked for headless shell rev 1243 at `chrome-headless-shell-linux64/`; a dir of symlinks plus 1228/1194 → 1243 dir symlinks worked. `BUN_OPTIONS` unset for every run. pre-pr passed 10/10 here.

**Update 2026-10-26:** #1452 merged. Tomorrow's main should read switch.perOp.overlay ~3.

## 2026-10-27 — switch.perOp.commit.root / .workspace (main cf742cd)

**No regression.** Both main runs exited 1 on golden.cli-startup-ms only (67.1/63.1, baseline 35.5, the usual noise). Counts held: root 8/8.5, workspace 7/7.5, sidebar 2/2.4, frame 4/4.3, overlay 3, stateNotify 2/2.5, spawns 0.5/0.6, idle 0. No open `perf:` issues; #1325 (`/proc` walk) is still open. Baseline not moved because of the ✗ timing. Tonight's history line is main run 2.

**Tracer that finally sees every setState.** A Proxy on `React.__CLIENT_INTERNALS…H` (setter-trapped, WeakSet of proxies) that wraps `useState`/`useReducer` setters and `useSyncExternalStore` subscribe callbacks with a 4-frame stack, plus `ROVE_COMMIT_TRACE` lines from `RenderProfiler`'s `onRender` (id, phase, actualDuration) and a `switch` mark from perf-measure. It catches ref-callback setStates (`safelyDetachRef`/`commitAttachRef`), which the 10-15 tracer missed. Imported first in `host-boot.tsx`; `ROVE_COMMIT_TRACE` must be added to the fixture's env passthrough in `visual-fixture.ts`.

**Per-switch commit anatomy (8 root commits within ~35 ms):** (1) click: `SidebarTree` onPress + `selectTask`/`activateTask`; (2) **root-only** nested-update: the footer (`keyboard-hints.tsx`, outside the sidebar/workspace Profilers) re-rendering on the ~12 `bumpStackVersion` from `useBindings` mount/unmount; (3) daemon echo + `use-terminal-geometry` attach; (4) ref detach/attach of the inline body ref while `bodyGeometry` is null; (5) the 0.00 ms commit, right after the footer's two compare-and-set `setSnapshot` calls; (6) `onResize` → `bumpGeomTick`; (7) acquire (`use-terminal-pty.ts:137–145`); (8) first data/publish.

**Approach.** Commit (2) was first attributed to no-op functional updaters queued in passive effects of the remounted tree: `useTurnPolls.reconcile` (`setRawTitles`/`setLiveTitles`/`setTurnVendors`, each returning `prev`) and `NotificationsProvider.markRead` (`removeUnread` returns `prev`). Both were changed to compare against a ref before calling setState, so neither enqueues anything on a no-change switch.

**Why it did not count.** The trace showed the setStates gone, but the root-only commit stayed (it is the footer, see above). Runs read root 8.5/8.4, workspace 7.5/7.4 against main tonight 8/8.5 and 7/7.5: noise. Not kept.

**Next:** commits (2) and (5) are both the footer: the stack-version store re-render and its effect's no-op `setSnapshot`. 10-15 (ref-compare) and 10-17 (subscription instead of version) each removed one source and the commit count did not move, so the footer probably needs both at once: no `useBindingStackVersion` read and no setState unless tokens change. Commit (4) is the inline ref callback (`Terminal.tsx:454`) detaching/attaching while `bodyGeometry` is null; read the `use-terminal-geometry.ts` header before touching it.

## 2026-10-28 — notes (main f2644bf)

**No regression.** Both main runs exited 1 on timings only: switch.shown 797/825, typing.echo 227/214, golden.cli-startup-ms 96/97, plus run 1's cold boot.* and vt-1mb-parse. A `perf:measure` of cf742cd (last night's main) on this machine read switch.shown 962, typing.echo 211 and cli-startup 87: a slow machine tonight, not code. Every count matched last night within 0.3. No open `perf:` issues; #1325 still open. Baseline not moved because of the ✗ timings. Tonight's history line is main run 2.

**Landed tonight as a PR from `perf/nightly-2026-10-28`:** the 10-27 "Next", both footer fixes at once. `useStatusKeyHintItems` no longer reads `useBindingStackVersion`; it subscribes through a new `subscribeBindingStack`, coalesces the bumps of one effect flush into one microtask, and calls `setSnapshot` only when the tokens/modal differ from a ref of what is shown (no functional updater at all). switch.perOp.commit.root 8.4/8.1 → 7.0/7.1 (2 of 2 runs), so root now equals workspace: the root-only footer commit (2) is gone. Frames, workspace, sidebar and timings unchanged; text frames byte-identical. **Lesson:** 10-15 and 10-17 each removed one half; the commit needed both the subscription and the no-enqueue compare.

**Sandbox:** Playwright asked for headless shell rev 1243 at `chrome-headless-shell-linux64/`; a dir of symlinks plus `INSTALLATION_COMPLETE` worked. `bun install` fails on `@next/swc-linux-x64-musl` (download), harmless. pre-pr's ui-evidence check wants the Capture line to name `/harness → xterm.js → PTY → OpenTUI` and a `1280×800` viewport.

**Update 2026-10-28:** #1525 merged. Tomorrow's main should read switch.perOp.commit.root ~7 (equal to workspace).

## 2026-10-29 — switch.perOp.commit.root / .workspace (main f87d55b)

**No regression.** Both main runs exited 1 on timings only: switch.shown 915/926, typing.echo 237/232, golden.cli-startup-ms 98.7/88.6, plus run 1's cold boot.* and vt-1mb-parse, run 2's daemon-connect-replay 25. A `perf:measure` of f2644bf (last night's main) on this machine read switch.shown 752, typing.echo 250, cli-startup 94.6: slow machine, not code (the 8 commits since touch web, weixin, wheel scroll, archive-moves-workspace). #1525 landed: switch.perOp.commit.root 8.5 → 7.1 (= workspace), as expected. Other counts held: sidebar 2, frame 4.2, overlay 3.1, stateNotify 2, spawns 0.7, idle 0. No open `perf:` issues; #1325 (`/proc` walk) still open. Baseline not moved because of the ✗ timings. Tonight's history line is main run 2.

**Approach.** Commit (4) of the 10-27 anatomy (inline body ref detach/attach while `bodyGeometry` is null). `setBodyEl` in `use-terminal-geometry.ts` deferred the `null` to a microtask (`if (!bodyElRef.current) setBodyElState(null)`), so a same-box detach/attach only calls `setBodyElState(el)` with the current value. Terminal render tests 47/47 passed.

**Why it did not count.** One run read root/workspace 7.5 against 7.1 on main tonight, frame 4.4 vs 4.2: no drop. The re-attach's `setState(el)` probably can't eager-bail (the fiber already has pending lanes from the geometry/acquire updates in the same commit), and its render was already batched into a commit that happens anyway. Not kept. **Lesson:** with the footer gone, re-trace (10-27 tracer) before targeting a commit from the old anatomy; the numbering has shifted.

**Sandbox:** Playwright asked for headless shell rev 1243 at `chrome-headless-shell-linux64/`; a dir symlink of `/opt/pw-browsers/chromium_headless_shell-1243` (plus 1228/1194 aliases) was enough. `BUN_OPTIONS=--smol` exported again and unset for every run.

## 2026-10-30 — notes, baseline moved (main 09d4de7)

**No regression.** Run 1 exited 1 on golden.cli-startup-ms only (60.2, the usual noise); run 2 exited 0 with every change past tolerance ✓ (commit.root/workspace 9.5 → 7.4, files 3 → 0, overlay 5 → 3, stateNotify 3.6 → 2.5, plus older ✓). So the landed work since the baseline counts as an optimization: **baseline.json is now run 2's metrics** (first move since the series start). Tonight's history line is run 2. No open `perf:` issues; #1325 still open.

**Reconciler tracer (cheaper than the 10-27 dispatcher proxy).** Temporarily patch `node_modules/.bun/react-reconciler@0.33.0*/…/cjs/react-reconciler.{development,production}.js`: insert a `__tr(kind, fiber)` helper right after `"use strict";` (not before `module.exports`, which sits inside a paren and gives a syntax error), call `__tr('U', fiber)` first thing in `scheduleUpdateOnFiber` and `__tr('C')` in `commitRoot`; gate on `/tmp/ctrace-on` and append JSON lines with a 6-frame stack to `/tmp/ctrace-<pid>.log`. `dev:sandbox` loads the development build from node_modules (not dist). Restore from a backup afterwards.

**Per-switch anatomy now (8 commits):** (1) click: SidebarTree + selectTask/activateTask; (2) mount ref attach (`use-terminal-geometry.ts` setBodyEl); (3) `use-tab-lifecycle.ts:79` + daemon echo; (4) ref re-attach + `use-terminal-pty.ts` 104–109/151 + `Terminal.tsx:308`; (5) **only** the inline ref's null→el re-attach pair; (6) onResize → bumpGeomTick + measure; (7) re-attach pair + effect measure + acquire (137–145); (8) first data/publish.

**Landed tonight as a PR from `perf/nightly-2026-10-30`:** `setBodyEl` skips state when the same box re-attaches (ref of the shown box) and defers a real null to a microtask. Unlike 10-29, it calls no setState at all on an unchanged box. switch.perOp.commit.root/workspace 7.0/7.4 → 6.4/6.4 (2 of 2), frames/timings unchanged, text frames byte-identical. The trace showed the pair never re-ran the measure effect (final state equal), so the header's "re-attach re-measures" claim looks stale — flagged in the PR.

**Sandbox:** Playwright asks for headless shell rev 1243 at `chrome-headless-shell-linux64/`; dir symlinks of `/opt/pw-browsers/chromium_headless_shell-1243` (plus 1228/1194) were enough. `BUN_OPTIONS=--smol` exported again; unset for every run. Render suite: 3 load flakes under the full run (paste, kitty, F5 recovery), all pass in isolation. pre-pr 10/10.

**Update 2026-10-30:** #1541 merged (with the owner's header-comment fix). Tomorrow's main should read switch.perOp.commit.root/workspace ~6.4. Set the git author explicitly before committing: the sandbox default is `Claude <noreply@anthropic.com>`, which counts as AI attribution.

## 2026-10-31 — switch.perOp.commit.root / .workspace (main 9017ab2)

**No regression.** Run 1 exited 1 on cold boot.* only (firstFrame 1137, ready 4386); run 2 on golden.vt-1mb-parse-ms only (134.2 against the 87.8 baseline; run 1 read 94.1, and the 10-28/10-29 history reads 142/184): noise. #1541 landed: commit.root/workspace 6.5/6.5 (baseline 7.4). Other counts held: sidebar 2.4, frame 4.3, overlay 3, paintRow 47, stateNotify 2.5, spawns 0.5, idle 0. No open `perf:` issues; #1325 still open. Baseline not moved (✗ entries). Tonight's history line is main run 2.

**Per-switch anatomy now (7 reconciler commits; the Profiler reads ~6.4):** (1) click: SidebarTree + selectTask/activateTask; (2) **a setState on the deleted outgoing TerminalSession**: `use-terminal-paint.ts` returns `setGrid` itself as the grid's ref, so the deletion's ref detach calls `setGrid(null)` on a deleting fiber (stack is all reconciler frames: `safelyDetachRef` ← `recursivelyTraverseDeletionEffects`); (3) daemon active-task echo (`external-store.ts:69`) + `use-tab-lifecycle.ts:81` `setHydrating(false)`; (4) mount: setBodyEl attach + `use-terminal-pty.ts` not-ready resets (104–109) + 151 + `Terminal.tsx:308`; (5) onSizeChange → bumpGeomTick + measure; (6) effect re-measure + acquire (137–145); (7) `[pty]` effect, onData/publish, `setRecovery`, `onRecovery`.

**Attempt 1: shared `NO_ROWS` for `useTerminalPty`'s snapshot (initial state and every `setSnapshot([])`).** Two runs: root 6.6/6.4 vs 6.5 on main. No drop: commit (4) also carries `setBodyElState(el)` (null → box), a real change, so the resets could never be the only thing in it.

**Attempt 2: the grid ref skips `setGrid(null)` when the owner is unmounting** (a layout-effect cleanup sets a flag; React runs a function component's layout cleanups before detaching child refs). The trace confirmed the deletion update was gone, but still 7 commits: the daemon echo and `setHydrating(false)` stopped sharing a commit and landed as two, in 8 of 8 switches. One run read root 7.3. The deletion commit was only absorbing that timing.

**Attempt 3: `useTabHydration` starts with `hydrating = false` when no tab is `kind: "engine"`.** It never applied: the fixture's bash tabs are engine-kind (an engine tab with a bash command), so verification still runs and line 81 still fires. Root 6.3 (noise). Not kept.

**Next:** (2) and (3) are linked. Removing (2) only helps if the echo and `setHydrating(false)` (a promise continuation after `engineSessionExists`/`discoverSessionId`) are also batched, or if hydration can finish synchronously for a tab whose command is not an engine binary. Read `rehydrateTabs` and how the fixture's tab becomes engine-kind first. The reconciler tracer from 10-30 still works; it also needs a `require("fs")` helper, and perf-measure can append `SWITCH i` markers to `/tmp/ctrace-*.log` between switches.

**Sandbox:** Playwright asks for headless shell rev 1243 at `chrome-headless-shell-linux64/`; dir symlinks of `/opt/pw-browsers/chromium_headless_shell-1243` (plus 1228/1194) were enough. `BUN_OPTIONS=--smol` exported again; unset for every run.

## 2026-11-01 — switch.perOp.commit.root / .workspace (main 2144cba)

**No regression.** Run 1 exited 1 on cold boot.* only (firstFrame 1196, ready 3425); run 2 exited 0 with nothing past tolerance. Against the baseline: commit.root/workspace 6.6/6.6 (7.4), sidebar 2.3, frame 4.1, overlay 3, paintRow 47, stateNotify 2.5, stateListener 2, spawns 0.6, idle 0; switch.shown 473, typing.echo 153. The 50 commits since 9017ab2 are mostly web Tailwind refactors; TUI-side ones (add/spawn merge, fork checkpoints, layerfs backend, skill banner) moved no count. No open GitHub issues at all (#1325 is closed). Baseline not moved (no ✓). Tonight's history line is main run 2.

**Approach (the 10-31 "Next", commit (3)).** `useTabHydration` keeps `pending` in a ref and returns `pending && activeWouldSpawn`, where `activeWouldSpawn` is false when every PTY key the active tab mounts (each split leaf) is live in the registry, so mounting only attaches. Verification still runs; its end re-renders only if the "restoring" gate was actually on screen. A probe confirmed it worked: on every switch back to a task, `pending=true spawn=false`, so `setHydrating(false)` was never called.

**Why it did not count.** Two runs: root/workspace 6.5/6.5 against 6.6 on main tonight, frame 4.3 vs 4.1. No drop. `setHydrating(false)` only shared commit (3) with the daemon active-task echo (`external-store.ts:69`); removing it leaves the echo, which commits by itself. Not kept. **Lesson:** commit (3) goes away only if the echo is suppressed (or folded into the click's commit, (1)); hydration is not a commit of its own. And per the 10-31 attempt 2, (2) only helps once (3) is gone.

**Sandbox:** bun 1.3.14 from npm. Playwright asks for headless shell rev 1243 at `chrome-headless-shell-linux64/`; a dir symlink `/tmp/pwshim/chromium_headless_shell-1243 → /opt/pw-browsers/chromium_headless_shell-1243` was enough. The checkout is shallow (50 commits); `git fetch --deepen=200 origin main` before comparing to the last history line, or it looks like a forced update.

## 2026-11-02 — switch.perOp.commit.root / .workspace (main bbfd8f1)

**No regression.** Run 1 exited 1 on cold boot.* only (firstFrame 848, ready 3558); runs 2 and 3 exited 0 with nothing past tolerance. Against the baseline: commit.root/workspace 6.1–6.3 (7.4), sidebar 2–2.2, frame 4–4.3, overlay 3, paintRow 43 (47), stateNotify 2–2.5, spawns 0.5, idle 0; switch.shown 488–499, typing.echo 167–174. No open GitHub issues. Baseline not moved (no ✓). Tonight's history line is main run 2.

**Approach (the 11-01 lesson: suppress the daemon active-task echo, commit (3)).** `RemoteOrchestrator.setActiveTask` set `activeTaskAcc` optimistically (synchronously, inside the click's `selectTask`, so it batches into commit (1)) and a FIFO of in-flight writes absorbed this client's own `active-task` echoes (the daemon publishes one per `task.setActive`, no dedupe, in request order); a sibling client's push still applied once our writes drained, and a rejected write fell back to the last pushed value. New module `src/client/remote-orchestrator-active-task.ts` + 4 unit tests (all passed).

**Why it did not count.** 3 runs each, alternating: switch.perOp.commit.sidebar 2/2/2.2 → 1.2/1.3/1.2 (the echo's sidebar re-render is gone), but root/workspace 6.2/6.1/6.3 → 6.1/6.4/6.3 (no drop), and **switch.shown.p50 490/499/488 → 560/581/601 (3 of 3, ~+90 ms)**. Every `useDaemonState` consumer re-rendering on `activeTaskId` is pulled into the click's commit, ahead of the new TerminalSession's mount/acquire, instead of landing after it alongside the PTY work. Not kept (diff was ~40 lines, trivially re-derivable).

**Next:** the echo commit is cheap where it is; folding it into commit (1) costs latency. If revisited, suppress it without moving work earlier: e.g. keep the cell untouched locally and drop only our own echoes when the value already matches what `selectedId` shows — but the cell then lags for `activeTaskId` readers (kanban, delete fallback), so check them first. Commit-count work on the switch path looks close to floor (6.x = click, ref detach, echo, mount, resize, acquire, first data); consider moving to another metric (paintRow 43/switch, frames 4/switch).

**Sandbox:** bun 1.3.14 from npm. Playwright asks for headless shell rev **1228** (a probe from a plain node dir says 1243 — trust the harness error); `/tmp/pwshim/chromium_headless_shell-1243 → /opt/…-1243/chrome-headless-shell-linux64` dir symlink plus 1228/1194 → 1243 aliases worked.

## 2026-11-03 — switch.perOp.paintRow / .styled (main 0646a7c)

**No regression.** Run 1 exited 1 on cold boot.* only (firstFrame 1256, ready 4541); run 2 exited 0 with nothing past tolerance: commit.root/workspace 6.4 (7.4), sidebar 2.3, frame 4.4, overlay 3, paintRow 43, stateNotify 2.3, spawns 0.6, idle 0; switch.shown 474, typing.echo 159.6. No open GitHub issues. Baseline not moved (no ✓). Tonight's history line is main run 2.

**Landed tonight as a PR from `perf/nightly-2026-11-03` (#1634):** moved off switch commits (near floor per 11-02) to paintRow. Every switch mounts a fresh `TerminalRowPainter`, which built and styled a `TextRenderable` for all ~43 rows; blank rows are `[]` from `xtermLineToChunks` and paint neither glyphs nor bg (the pane box owns the background). Fresh slots now skip empty rows (rows array sparse). switch.perOp.paintRow/styled 43 → 2.3/1.6 (2 of 2, ✓), timings flat, switch.png byte-identical. Typing frames differ in the number of `B>` prompts, but main alone varies 1–3 between runs: noise.

**Next:** once #1634 lands the run should show ✓ on paintRow/styled; move the baseline then. Remaining switch counts: frame 4.3, overlay 3 (three overlay passes per switch: mount, resize, first data).

**Sandbox:** bun 1.3.14 from npm; `/tmp/pwshim/chromium_headless_shell-{1243,1228,1194} → /opt/pw-browsers/chromium_headless_shell-1243` dir symlinks were enough. Commit as the owner (`GIT_AUTHOR_*`/`GIT_COMMITTER_*`), not the sandbox default.

## 2026-11-04 — switch.perOp.spawns (main 0bc1630)

**No regression.** Run 1 exited 1 on cold boot.* and vt-1mb-parse (920/4135/155.7); run 2 exited 0 and every change past tolerance was ✓ (commit.root/workspace 7.4 → 6, stateListener 3.5 → 2), so **baseline.json is now run 2's metrics**. A third main run (alternating with the attempt) read root 6.1, switch.shown 491. #1634 (blank-row painter skip) is still open, so paintRow/styled still read 43 on main. No open GitHub issues. Tonight's history line is main run 2.

**Landed tonight as a PR from `perf/nightly-2026-11-04` (#1645):** moved to spawns. Every per-switch/per-key spawn is `engine.foregroundWalk`: the TUI's `live-engine.ts` runs `ps -A` every 2 s once any PTY has a pid (idle.spawns is 0 only because no pid is registered during the idle phase). The interval tick now skips the walk when the walked pid set is unchanged, no OFF-edge miss is pending, every key has a PTY whose `lastOutputAtMs()` equals the stamp taken before the last walk, and the last walk is < 10 s old (`maxQuietSkipMs`). `probe()` itself is unchanged (tests call it directly). switch.perOp.spawns 0.5/0.5 → 0.2/0/0.2 (3 of 3); typing.perOp.spawns stays 0.2 (every key echoes, by design). switch.shown 435/491 main vs 472/507/487: inside main's spread. idle/switch text frames byte-identical; typing differs only in the `B>` prompt count (noise, see 11-03).

**Next:** aux-only keys (hosted tabs this TUI never attached, incl. parked tabs dropped from the registry) have no output stamp and always force a walk; in real use with parked tabs the skip rarely applies. `pty.list` could carry a per-session last-output stamp from the PTY host to cover them. The daemon also walks (`daemon-runtime.ts foregroundEngines`, pid 1694 in spawn.jsonl) — check its cadence.

**Sandbox:** bun 1.3.14 from npm. The harness asked for headless shell rev **1228** (node from the harness dir says 1243); `/tmp/pwshim/chromium_headless_shell-{1243,1228} → /opt/pw-browsers/chromium_headless_shell-1243` dir symlinks worked. The 502 from `create_pull_request` still created the PR — list before retrying.

**Update 2026-11-04:** #1634 merged. Next main should read switch.perOp.paintRow/styled ~2 (✓ against the 47 baseline); move the baseline only if every past-tolerance change is ✓.

**Update 2026-11-04:** #1645 merged. Tomorrow's main should read switch.perOp.spawns ~0.1–0.2 (was 0.5).

## 2026-11-05 — golden.cli-startup-ms (main cbf2709)

**No regression.** Run 1 exited 1 on cold boot.firstFrame only (1012.9); runs 2 and 3 on switch.perOp.stateListener 2 → 3.5 only. That count is bimodal on main with no related code (3.5 on 11-03, 2 on 11-04, 2/3.5/3.5 tonight), so noise; flagged to the owner in case it settles at 3.5. #1634 and #1645 landed: switch.perOp.paintRow/styled 43 → 1–2.2 (✓), switch.perOp.spawns 0.5 → 0.1–0.3. Other counts held (root/workspace 6–6.5, sidebar 2, frame 4, overlay 3, idle 0). No open GitHub issues. Baseline not moved (every run had a ✗). Tonight's history line is main run 2.

**Switch counts are at floor in real work.** The 3 overlay passes per switch are mount (NO_ROWS, cols 80), geometry settle (NO_ROWS, real cols) and first data; the first two are identity passes on empty rows, so hiding them would only move the counter. typing spawns 0.2/key are the 2 s walk with output flowing, by design (#1645).

**Landed tonight as a PR from `perf/nightly-2026-11-05` (#1654):** moved to golden.cli-startup-ms. In-process import timing of `src/cli/index.ts`'s static graph: `cli-failure` → `failure-hint` → `tui/i18n` (248 KB of messages) ~10 ms, `open-dir-cmd` → `orchestrator-bridge` → daemon client ~11 ms, both on every call including `--version`. Both are dynamic now (bridge per call site, cli-failure in the top-level catch, `runOpenDirectory` and its bridge import). cli-startup 53.4/66.7/56.8 (main) → 41.7/43.3, every count unchanged. `test/cli/index-*.test.ts` counted `setImmediate` ticks after importing index.ts; the extra import hops outran them, so index.ts now exports `cliDone` and the suites await it.

**Next:** what remains of `--version` (~42 ms vs ~24 ms for `version.ts` alone): `env.ts` (~11 ms, rove-daemon pre-rename-runtime/compat-env) and `cli/startup.ts` (~10 ms, state layout + key migrations run on every call). A per-module timer: `for m of mods: t=performance.now(); await import(m)` in one process (don't include index.ts itself, it runs main()).

**Sandbox:** bun 1.3.14 from npm. Harness Playwright asks for headless shell rev 1228; `/tmp/pwshim/chromium_headless_shell-{1243,1228} → /opt/pw-browsers/chromium_headless_shell-1243` dir symlinks worked (the 1243 dir already has `chrome-headless-shell-linux64/`, so no per-file symlinks needed).

**Update 2026-11-05:** #1654 merged. Next main should read golden.cli-startup-ms ~42 (was 53–67).

## 2026-11-08 — golden.cli-startup-ms, lazy node:crypto (main 35b16fd)

**No regression.** Runs 1 and 2 exited 1 on switch.perOp.stateListener 2 → 3.6 only (11-05 main read 3.5, so not new since the last history line). Attributed per cell with a temporary `profileTick` keyed by cell: per switch, `orchestrator.active-task` 1 + `row.status` 1 (the 2-mode), plus `UiPrefsSync`'s pane orchestrator `raw.state` cell 1 (the KV `follow` echo of the TUI's own state write coming back on the daemon's `state` push, host-boot.tsx) and `engineState`/`engineTabState` 0.6. One listener each, no commits behind them; whether the echo lands inside the window is timing, hence 2/3.5. Not a regression; the baseline's 2 is the low mode. Every other past-tolerance change is ✓ (paintRow/styled 43 → 1.4, cli-startup 74.8 → 31.7, boot.firstFrame 614.6 → 301.3 on run 2), but the ✗ keeps the baseline from moving. No open GitHub issues. Tonight's history line is run 2.

**Tried, not kept:** `env.ts` (`createHash`) and `layout-migration.ts`/`retire-layout.ts` (`randomUUID`) import `node:crypto` on every CLI call, and an isolated `await import("node:crypto")` reads ~6 ms. Made them lazy (`process.getBuiltinModule`, global `crypto.randomUUID()`). `--version` 25 alternating runs: main 29.1 / new 29.5 ms median. Cause: the ~6 ms is the first `node:*` builtin's shared init, not crypto (`node:fs` first → 8.3 ms, crypto after it 0.9 ms), and `node:fs` is needed anyway. **Don't retry lazy builtins for cli-startup.** What remains (~20 ms over bare `bun -e 1` at 9 ms) is transpiling ~20 source modules; the golden times `src/cli/rove.ts`, while users run the bundled `dist/cli/rove.js`, so further source-graph trimming buys users little.

**Next:** the baseline is stale (paintRow 43, cli-startup 74.8) and the bimodal stateListener blocks every move. Owner call: move it by hand to a 3.5-mode run, or let the cell-level split above decide (e.g. count only listeners that commit).

**Sandbox:** bun 1.3.14 from npm; `ELECTRON_SKIP_BINARY_DOWNLOAD=1` needed for `bun install` (rove-desktop postinstall fetches Electron). Harness asks for headless shell rev 1228; per-file symlinks from `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-1228/chrome-headless-shell-linux64/` worked.

## 2026-11-09 — switch.perOp.stateListener, unpublish `inboxVisits` (main 722e4c8)

**No regression.** Runs 1 and 2 exited 1 on switch.perOp.stateListener 2 → 3.6 only, the same bimodal count as 11-05/11-08 (not new since the last history line). Everything else held or improved: commit.root/workspace 6.4–6.5, sidebar 2.2, frame 4.3, overlay 3, paintRow/styled 1–1.4 (✓), spawns 0.2, idle 0; switch.shown 353–361, typing.echo 125, cli-startup 30.5–38. 13 commits since 35b16fd, mostly web/CLI; none touched the switch path. No open GitHub issues. Baseline not moved (the ✗). Tonight's history line is run 2.

**Tried, not kept (no measurement run):** traced the per-switch `raw.state` listener from 11-08 to its source. Each switch writes `inboxVisits` (`writeInboxVisit`, `setQuiet`) → 250 ms flush → daemon `state-watcher` publishes the whole state to every client → `UiPrefsSync` `adopt` → `kv.follow` → `merge` (JSON.stringify of every key, then a no-op). Idea: add `inboxVisits` to `isUnpublishedStateKey`, like `lastActive.taskId`. Dropped before measuring: `test/render/inbox-remote-visits.test.tsx` pins "an open Inbox follows another window's visit", so it is a user-visible behavior change, and the daemon has no `experimental.*` gate. Also note `follow` copies unpublished keys from `store`, not from `quiet`, so unpublishing a quiet key as-is would revert its flushed value on the next push. **Don't retry without the owner dropping cross-window Inbox RECENT sync.**

**Next / owner call:** the stateListener ✗ has now blocked the baseline three runs running while paintRow/styled (43 → 1) and cli-startup (74.8 → 30–38) are ✓. Either move the baseline by hand to a 3.6-mode run, or decide cross-window visit sync isn't needed (then the change above removes one listener and one daemon push per switch, for every client). Switch counts otherwise at floor (see 11-02, 11-05).

**Sandbox:** bun 1.3.14 from npm; `ELECTRON_SKIP_BINARY_DOWNLOAD=1` for `bun install`; per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-{1228,1243}/chrome-headless-shell-linux64/` worked.

## 2026-11-10 — notes, baseline moved, no attempt (main f06e9f5)

**No regression.** Run 1 exited 0 with every past-tolerance change ✓ (switch.perOp.paintRow/styled 43 → 2.2), so **baseline.json is now run 1's metrics**. Run 2 exited 1 on switch.perOp.stateListener 2 → 3.5 only (the bimodal count from 11-05/08/09). Counts held: commit.root/workspace 6, sidebar 2, frame 4, overlay 3, spawns 0.2, idle 0; switch.shown 450–459, typing.echo 161–163, cli-startup 36–47. 71 commits since 722e4c8, mostly web; #1875 (row draw into cell buffers) and #1867 (bottom-up row check) touched the terminal pane and moved no count. No open GitHub issues. Tonight's history line is run 1.

**The new baseline's timings are run 1's, on the slow side** (boot.firstFrame 882.6, boot.ready 2617; run 2 read 447/2041), so a boot regression now has more slack before it shows. Its stateListener is the low mode (2), so the bimodal ✗ still fires on high-mode runs.

**Looked at, not attempted:** golden.vt-1mb-parse-ms. An in-process probe (5 runs) puts raw `@xterm/headless` parse of the same 1 MB at 32–69 ms and Rove's overhead (2–4 snapshot refreshes of ~4 ms each, plus the 5 ms poll) at ~13–23 ms; the first run is JIT-cold. Nothing to gain there that clears the 50%/15 ms timing tolerance, and it has no count to drop. Switch counts are still at floor (see 11-02, 11-05); stateListener is waiting on the owner's call (11-09).

**Sandbox:** bun 1.3.14 from npm; `ELECTRON_SKIP_BINARY_DOWNLOAD=1` for `bun install`; per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-{1228,1243}/chrome-headless-shell-linux64/` worked.

## 2026-11-12 — notes, attempt landed as a PR (main 110c71f)

**No regression.** Run 1 exited 1 on boot.firstFrame 953.7 and switch.perOp.paintRow/styled 3.3 → 4.5; run 2 on paintRow/styled 8.1 only; run 3 exited 0 (paintRow 3.3). The baseline commit 9626995 measured twice tonight read paintRow 4.5/4.8, so the 3.3 baseline is a low draw of a count that swings with the live-bash fixture. Not bisected. No open `perf:` issues. Baseline not moved (no main run was all-✓). Tonight's history line is run 3.

**Landed tonight as a PR from `perf/nightly-2026-11-12`:** the 6 → 8 switch commits that arrived with the live-bash fixture (#1905) were a resize pair. A temporary `profileTick` in `XtermTaskPty.resize` read 148x42→148x43 then 148x43→148x42 on every switch. `TerminalSession` mounts per tab key with `recovery = null`; the body is measured one row taller, the reused live PTY is resized to it (SIGWINCH, bash redraws), then `onRecovery` replays "live", the "Live process reattached" row appears and the PTY is resized back (second redraw). The pane now seeds `recovery` from `registry.get(key).currentRecovery()` (new optional `TaskPtyLike` method, implemented by `HostedTaskPty`), so the first layout already reserves the row. 4 of 4 runs: commit.root/workspace 8 → 6, feed 2.1 → 0–0.5, overlay 5 → 3, refresh 3.1 → 1–1.4, paintRow/styled → 1–2; switch.shown and typing.echo flat or better; switch.png byte-identical to main.

**Idle-phase artifact (not a regression):** a boot burst (~7 stateNotify, ~18 stateListener, ~4 commits) lands 2.6–3.7 s after firstFrame on main and branch alike. The idle window starts 3 s after `boot.ready`, so a faster boot pulls the burst into it (two branch runs read idle.commit.root 2/5, idle.stateListener 9/18 with boot.ready ~1670 vs ~1870). If idle ✗s keep showing, wait for quiet (e.g. 2 s with no counter row) before the idle phase instead of a fixed 3 s.

**Next:** with the resize pair gone, switch commits are back at the pre-fixture 6. Remaining: per-switch publish 1 (the first data) is the floor.

**Sandbox:** bun 1.3.14 from npm; per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-1228/chrome-headless-shell-linux64/` (the harness asks for 1228; plain node asks for 1243, which `/opt/pw-browsers` already has).

**Update 2026-11-12:** #1995 merged. Next main should read switch.perOp.commit.root/workspace ~6 (was 8), feed ~0–0.5, overlay 3 (✓ against the current baseline); move the baseline only if every past-tolerance change is ✓.

## 2026-11-13 — notes, baseline moved, no attempt (main 4c344c3)

**No regression.** Run 1 exited 0 and every past-tolerance change was ✓ (#1995 landed: switch.perOp.commit.root/workspace 8 → 6, feed 2.1 → 0.2, overlay 5 → 3, refresh 3.1 → 1.1, paintRow/styled 3.3 → 1.5), so **baseline.json is now run 1's metrics**. Other counts held: sidebar 2, frame 2.3, publish 1.1, stateNotify/stateListener 2, spawns 0, idle 0, typing 1/key everywhere. Timings: boot.firstFrame 623.7, boot.ready 2474, switch.shown 170, typing.echo 130.3. golden.mem-per-tab-mb 9.2 (history swings 4.7–9.2: noise). 32 commits since 110c71f, none on the switch/typing path. No open `perf:` issues. Tonight's history line is run 1.

**Looked at, not attempted: boot.firstFrame.** Temporary `profileMark`s (one probe run, firstFrame 517.6): process start → `startTui` 89 ms, `ensureGlobalRoveHooks` 18 ms, importing `start-workspace.tsx`'s graph (plus plugin-engines, skill-status) **241 ms**, cell-pixel query 7 ms, `connectOrStartDaemon` 5 ms, `orchestrator.init` 7 ms, page registration 6 ms, then `createCliRenderer` + first React render **144 ms**. A per-module import timer (fresh process, `--conditions=browser`) reads `@opentui/core` 313–343 ms alone, then `terminal/registry` 54–59 (xterm), `workspace/host` 48–50, `host-boot` 41–43, `@opentui/react` 22–49, `bundled-pages` 13–26; everything else < 12. The cost is the locked UI dependency plus modules the first frame needs; the daemon round-trips are already cheap. Lazy-loading the first screen won't clear the 50%/15 ms tolerance reliably on a metric this noisy (300–1250 in history). **Don't retry firstFrame via import trimming** unless OpenTUI's own load changes.

**Seen in spawn.jsonl (unmeasured):** during fixture seeding, each `rove api add` costs the daemon 3 identical `git rev-parse --show-toplevel` for the same cwd (`repos.resolveRepoRoot`), so 9 spawns. It is outside every measured phase, so it can't count here; a per-request memo would save 2 spawns per task create.

**Next:** per-op counts are at floor on every path (switch 6 commits = click, ref detach, echo, mount, resize, acquire; typing 1 of each; idle 0). Further nightly attempts need a new scenario (e.g. an engine tab streaming output, many tasks in the sidebar, a split pane) to expose new counts — owner call whether to extend perf-measure.

**Sandbox:** bun 1.3.14 from npm. `/opt/pw-browsers/chromium_headless_shell-1243` already has `chrome-headless-shell-linux64/`; a dir symlink `/tmp/pwshim/chromium_headless_shell-1243` → it (plus a 1228 alias) was enough. One measure run takes ~75 s.

## 2026-11-14 — notes, no attempt (main 80cda97)

**No regression.** One run, exit 0, nothing past tolerance in either direction, so the baseline is unchanged. Counts held at floor: switch commit.root/workspace 6, sidebar 2, frame 2.4, overlay 3, stateNotify/stateListener 2, spawns 0; typing 1/key everywhere. Timings: boot.firstFrame 533.9, boot.ready 1612, switch.shown 168, typing.echo 136.8, cli-startup 31.8. idle.commit.root/workspace/frame 1 (tolerance 1): a single commit at sec 5 after firstFrame, the late tail of the boot burst described on 11-12 (fast boot.ready pulls it into the window), not a timer — the 5 s pollers would fire twice. No open `perf:` issues.

**No attempt:** every measured per-op count is at its floor (see 11-13), and the one known saving (3× `git rev-parse` per `rove api add`) lies outside every measured phase, so it cannot count under the rules. Same owner call as 11-13: extend perf-measure with a new scenario (streaming engine tab, many sidebar tasks, split pane), and/or make the idle phase wait for 2 s of quiet instead of a fixed 3 s.

**Sandbox:** bun 1.3.14 from npm. The harness asks for headless shell rev 1228; `/opt/pw-browsers/chromium_headless_shell-1243` already contains `chrome-headless-shell-linux64/` (no `chrome-linux/`), so dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → it are all that's needed. The per-file `chrome-linux/*` recipe in the routine prompt does not match this image.

## 2026-11-15 — notes, no attempt (main 2deff57)

**No regression.** Run 1 exited 1 on boot.firstFrame 623.7 → 968.5 only; run 2 exited 0 (firstFrame 472.6, boot.ready 2105) with nothing past tolerance in either direction, so the baseline is unchanged. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.7, overlay 3, stateNotify/stateListener 2, spawns 0; typing 1/key everywhere; idle 0 commits/frames. Timings: switch.shown 172, typing.echo 135.3, cli-startup 37.2, vt-1mb-parse 129.5 (inside tolerance). 6 commits since 80cda97; one touched `packages/rove/src` (#2073, send to idle main row), off the measured paths. No open `perf:` issues. Tonight's history line is run 2.

**No attempt:** same as 11-13/11-14 — every measured per-op count is at its floor, and the known saving (3× `git rev-parse` per `rove api add`) is outside every measured phase. The owner call stands: extend perf-measure with a new scenario (streaming engine tab, many sidebar tasks, split pane) so nightly runs have something to optimize.

**Sandbox:** bun 1.3.14 from npm (first `bun install` fails on rove-desktop's postinstall; a second run passes). Dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243` are all that's needed; the harness asks for 1228.

## 2026-11-16 — notes, no attempt (main b2a4432)

**No regression.** Run 1 exited 1 on a slow cold boot (boot.firstFrame 623.7 → 1045.9, boot.ready 2474 → 4478) plus the 11-12 boot-burst artifact in the idle window (idle.stateNotify 7, stateListener 18, commit.root/workspace 5, sidebar 3, frame 4 — the exact burst shape, here landing late because boot was slow). Run 2 exited 0 with nothing past tolerance (firstFrame 515.2, boot.ready 2153, idle all 0). Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.4; typing 1/key everywhere. Timings: switch.shown 193, typing.echo 139.5, cli-startup 39.6. 17 commits since 2deff57, mostly web; 12 files under `packages/rove/src` touched (task rows, tree menu, task-create flow), none on the switch/typing path. No open `perf:` issues. Baseline unchanged. Tonight's history line is run 2.

**No attempt:** every measured per-op count is still at its floor (11-13). The idle-window burst has now false-flagged twice (11-12, 11-16); making the idle phase wait for ~2 s with no counter row instead of a fixed 3 s after `boot.ready` would remove it. Owner call stands: that harness change, and a new scenario (streaming engine tab, many sidebar tasks, split pane) so nightly runs have something to optimize.

**Sandbox:** bun 1.3.14 from npm with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`. ~75 s per run.

## 2026-11-17 — tooling regression, fixed as a PR (main 4a510ee)

**Tool regression, no product regression.** `perf:measure` died in its `perf:golden` step: #2100 (69f86b9) made daemon boot call `orch.settleProjectRows` (`rove-daemon/src/daemon/stores.ts:99`), and `scripts/perf-golden.ts`'s inline stand-in orchestrator lacked it → `TypeError`, then `JSON Parse error: Unexpected EOF` in perf-measure. Fix (one line, the no-op from `test/daemon/harness.ts`) is #2102 from `perf/nightly-2026-11-17`. Tonight's numbers were measured with that patch applied on top of main.

Run 1 (patched) exited 0, nothing past tolerance: firstFrame 416.1, boot.ready 1753, switch.shown 149, typing.echo 132.1, cli-startup 31.1; switch commit.root/workspace 6, sidebar 2, frame 2.2; typing 1/key. idle.commit.root/workspace/frame 1 (inside tolerance 1) — the boot-burst tail again on a fast boot. Baseline unchanged. No optimization attempted (regression night).

**Owner calls still open:** idle phase should wait for quiet instead of a fixed 3 s; a new scenario so nightly has counts to optimize. Also: perf-golden's fake orchestrator could import `fakeOrchestrator` so daemon contract changes can't silently break it again.

**Sandbox:** bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

**Update 2026-11-17:** #2102 merged. Next run needs no local patch to perf-golden.ts.

## 2026-11-18 — notes, no attempt (main 19205f8)

**No regression.** One run, exit 0, nothing past tolerance in either direction, so the baseline is unchanged. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.5, overlay 3, stateNotify/stateListener 2, spawns 0.1; typing 1/key everywhere (spawns 0.07, the 2 s foreground walk); idle 0. Timings: boot.firstFrame 847.9 (+224, inside the 50% tolerance), boot.ready 2194, switch.shown 194, typing.echo 156.4, cli-startup 34.4, vt-1mb-parse 118. 27 commits since 4a510ee (28 files under `packages/rove/src`), no count moved. Only open issue is #2106 (panel-show), so no `perf:` issues. Tonight's history line is this run.

**No attempt:** same as 11-13 to 11-17. Every measured per-op count is at its floor. The owner calls still stand: give the nightly a new scenario so it has counts to optimize, and make the idle phase wait for quiet instead of a fixed 3 s.

**Sandbox:** bun 1.3.14 from npm; `bun install --frozen-lockfile` passed on the first try. Dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-11-19 — notes, no attempt (main 58b8180)

**No regression.** Run 1 exited 1 on switch.perOp.paintRow/styled 1.5 → 2.8; the rerun read 1.6/1.6, exit 0, so run 1 was noise (history has ranged 1.2–2.0 since 11-13). The history line is the rerun. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.6, overlay 3, stateNotify/stateListener 2, spawns 0; typing 1/key everywhere (spawns 0.03); idle 0. Timings: boot.firstFrame 484.3, boot.ready 1712, switch.shown 204, typing.echo 156.6, cli-startup 36.6, vt-1mb-parse 98.2 (run 1: 136.2). 5 commits since 19205f8 (13 files under `packages/rove/src`). No open `perf:` issues.

**No attempt:** same as 11-13 to 11-18. The owner calls still stand: a new scenario for the nightly, an idle phase that waits for quiet, and maybe a wider count tolerance for paintRow/styled (one noisy switch of ~13 rows swings the per-op mean past 1).

**Sandbox:** bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-11-20 — notes, no attempt (main 32fd704)

**No regression.** Run 1 exited 1 on switch.shown.p50 170 → 403 only; the rerun read 198, exit 0, nothing past tolerance either way, so run 1 was noise. The history line is the rerun. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.5, overlay 3, stateNotify/stateListener 2, spawns 0; typing 1/key everywhere (spawns 0.03); idle 0. Timings: boot.firstFrame 570, boot.ready 2008, switch.shown 198, typing.echo 153.3. 3 commits since 58b8180 (3 files under `packages/rove/src`). No open `perf:` issues. Baseline unchanged.

**No attempt:** same as 11-13 to 11-19. Owner calls still stand: a new scenario for the nightly, an idle phase that waits for quiet, and a wider tolerance for single-sample timing outliers (switch.shown p50 over 10 switches jumped 2.4× once tonight).

**Sandbox:** bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-11-21 — notes, no attempt (main c7544b5)

**No regression.** One run, exit 0, nothing past tolerance either way; baseline unchanged. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.6, overlay 3, stateNotify/stateListener 2, feed 0, paintRow/styled 1, spawns 0; typing 1/key everywhere (spawns 0.03 = one `engine.foregroundWalk` `ps -A` landing in the window, the throttled poll from #1645); idle 0. Timings: boot.firstFrame 708, boot.ready 2527, switch.shown 214, typing.echo 154.4, cli-startup 40.8, vt-1mb-parse 114.4 (all inside tolerance). 4 commits since 32fd704 (web error page, workspace trust, Inbox visits, low-disk warning), none on the switch/typing path. No open `perf:` issues.

**No attempt:** same as 11-13 to 11-20. Owner calls still stand: a new nightly scenario (streaming engine tab, many sidebar tasks, split pane), an idle phase that waits for quiet, and a wider tolerance for single-sample timing outliers.

**Sandbox:** bun 1.3.14 from npm; `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243` (the harness launches 1228).

## 2026-11-22 — notes, no attempt (main 1d0670f)

**No regression.** One run, exit 0, nothing past tolerance either way; baseline unchanged. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 3, overlay 3, stateNotify/stateListener 2, paintRow/styled 1, spawns 0; typing 1/key everywhere (spawns 0.03); idle commits/frames 0. idle.spawns 1 (tolerance 1) is one 10 s `engine.foregroundWalk` `ps -A` landing in the idle window, the same throttled poll seen in typing. Timings: boot.firstFrame 821.3, boot.ready 2462, switch.shown 209, typing.echo 180.3 (+50 ms, inside 50%), cli-startup 41.9, vt-1mb-parse 129.6. 2 commits since c7544b5; one touches `packages/rove/src` (sidebar fold persistence in `use-tree-state.ts`), off the switch/typing path. No open `perf:` issues.

**No attempt:** same as 11-13 to 11-21. Owner calls still stand: a new nightly scenario (streaming engine tab, many sidebar tasks, split pane), an idle phase that waits for quiet, and a wider tolerance for single-sample timing outliers.

**Sandbox:** bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; `/tmp/pwshim/chromium_headless_shell-{1243,1228}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-11-23 — notes, no attempt (main 7187449)

**No regression.** Run 1 exited 1 on idle only (commit.root/workspace 5, sidebar 3, frame 4, stateNotify 7, stateListener 18; plus boot.firstFrame 862.9). That is the boot burst from 11-12 landing in the idle window, not a regression. Run 2 exited 0 with nothing past tolerance and idle back at 0. Run 2 counts: switch commit.root/workspace 6, sidebar 2, frame 2.7, overlay 3, stateNotify/stateListener 2, paintRow 1.7, spawns 0; typing 1/key. Timings: firstFrame 549.5, boot.ready 2021, switch.shown 172, typing.echo 146.5, cli-startup 44.6, vt-1mb 98.3. 3 commits since 1d0670f (#2142 single-panel width setting, #2143 docs, #2144 test), none on the measured paths. No open `perf:` issues. Baseline unchanged; tonight's history line is run 2.

**No attempt:** same as 11-13 to 11-22. Owner calls still stand: a new nightly scenario, an idle phase that waits for quiet (tonight's run 1 is another false ✗ from the fixed 3 s wait), and a wider tolerance for single-sample timing outliers.

**Sandbox:** bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; the preinstalled shell lives at `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/` (not `chrome-linux/` as the routine prompt says); per-file symlinks into `<shim>/chromium_headless_shell-{1228,1243}/chrome-headless-shell-linux64/`. The harness asks for 1228. The routine prompt still says `packages/kobe*`; the paths are `packages/rove*`.

## 2026-11-24 — notes, no attempt (main 505da12)

**No regression.** One run, exit 0, nothing past tolerance. Counts: switch commit.root/workspace 6, sidebar 2, frame 2.7, overlay 3, stateNotify/stateListener 2, paintRow 1.4, spawns 0; typing 1/key (spawns 0.03). Timings: firstFrame 687, boot.ready 2105, switch.shown 185, typing.echo 160.4, cli-startup 35.6, vt-1mb 88.5. 3 commits since 7187449 (#2147 web canvas terminal close, #2148 docs, 0.9.300 release), none on the measured paths. No open `perf:` issues. Baseline unchanged.

**No attempt:** same as 11-13 to 11-23. Owner calls still stand: a new nightly scenario, an idle phase that waits for quiet, and a wider tolerance for single-sample timing outliers.

## 2026-11-25 — notes, no attempt, baseline not moved (main 88cb13b)

**No regression.** Run 1 exited 1 on boot.firstFrame 1145.7 and idle commit.root/workspace 5, sidebar 3, frame 4, stateNotify 7, stateListener 18: the boot burst from 11-12 landing in the fixed 3 s idle window. Run 2 exited 0; its only past-tolerance change was typing.echo 130.3 → 44.8 ✓. Counts at floor: switch commit.root/workspace 6, sidebar 2, frame 2.3, overlay 3, stateNotify/stateListener 2, paintRow 1.8, spawns 0; typing 1/key. 4 commits since 505da12 (#2149 sort line/Files header chips dropped, #2150 ctrl+a previous task, #2151 pi trust, #2152 inbox ack). No open `perf:` issues. Tonight's history line is run 2.

**typing.echo/switch.shown gain is the machine, not code:** 505da12 (parent of #2149) measured on tonight's sandbox reads typing.echo 45.9, switch.shown 100; 16165fb reads 47.2/117. Earlier nights read 130–165 / 170–185. So the baseline was **not** moved even though run 2 was all-✓; moving it to a faster sandbox would make normal-speed nights ✗ on typing.echo (45 × 1.5 = 67 ms limit).

**No attempt:** same as 11-13 to 11-24. Owner calls still stand: a new nightly scenario, an idle phase that waits for quiet, a wider tolerance for timing outliers — and now: whether the routine should move the baseline on a timing-only ✓ when the parent commit reads the same.

**Sandbox:** as 11-24 (bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-{1228,1243}/...`).

## 2026-11-26 — regression bisected to #2173 (sidebar hover), not fixed (main e67be33)

**Regression, reproduced.** Run 1 exited 1 on the boot burst landing in the idle window (idle commit.root/workspace 5, sidebar 3, stateListener 18; boot.firstFrame 2122.9, boot.ready 3945) and on switch.perOp.paintRow/styled 1.5 → 3. Run 2 exited 1 on switch.perOp.commit.root 6 → 7.1 and paintRow/styled 1.5 → 2.9. typing.echo 130.3 → 44 ✓ is the fast sandbox again (see 11-25). Tonight's history line is run 2.

**Bisect (one run per commit, same sandbox), switch.perOp commit.root / commit.sidebar / paintRow:** 88cb13b 6 / 2 / 1.2 · e55f651 6 / 2 / 1.7 · 97393b4 6 / 2 / 1.0 · f138206 6 / 2 / 1.0 · **6425b0c 6.7 / 2.7 / 1.4** · 11e3524 6.9 / 2.9 / 1.6 · bf6cbaa 6.8 / 2.7 / 2.0 · b1370d2 6.9–6.7 / 2.8–2.7 / 2.7–2.2 · 9196cf2 6.9 / 2.7 / 2.1 · 968c8a9 6.5 / 2.5 / 2.0 · 53193e4 6.7 / 2.7 / 1.4 · 7d20185 6.9 / 2.9 / 2.8 · e67be33 6.6–7.1 / 2.6–2.7 / 2.1–3.0.

**Cause of the commit shift: 6425b0c (#2173, sidebar rows answer the pointer).** `useHoverFill` keeps `hovered` in `useState` on every sidebar row. perf-measure switches tasks by `mouse.click` on the sidebar row, so the pointer moves from row A to row B on every switch: onMouseOut/onMouseOver re-render the sidebar (+~0.7 commit.sidebar and commit.root per switch). That is the feature drawing the hover fill, so there is no clear fix. Not fixed.

**paintRow/styled:** not tied to one commit. It moves with switch.perOp.feed (bash output landing in the switch window: 0.1 at 88cb13b, 0.6–0.9 at HEAD), the same live-bash swing seen 11-12. A temporary `profileTick` in `XtermTaskPty.resize` showed one 148x44 → 148x44 same-size resize per switch (the per-mount dedup in `useTerminalHostCursor` resets on remount). That is the floor publish of 1, not the extra rows. Left as noise. HEAD reads 2.1 / 2.9 / 3.0 against a 2.5 limit.

**No optimization attempted** (the routine does not optimize on a regression night). Owner calls: accept the hover cost and move commit.root/sidebar in the baseline (6 → ~7, 2 → ~3), or have perf-measure switch tasks by keyboard so pointer hover stays out of the switch count. The 11-13 to 11-25 calls still stand (idle phase that waits for quiet; tonight's run 1 is that false ✗ again).

**Sandbox:** as 11-25.

## 2026-11-27 — switch.perOp.commit.root / .sidebar, hover painted without React state (main c43c80a)

**No regression.** One run, exit 0; only typing.echo 130.3 → 46.8 ✓ past tolerance (the fast sandbox, as 11-25/11-26, so the baseline was not moved). Switch commit.root 6.7 / sidebar 2.7 sit just inside tolerance; paintRow/styled 2.2. 54 commits since e67be33. No open `perf:` issues. Tonight's history line is that run.

**Approach.** Took 11-26's bisect at its word (#2173 `useHoverFill` state re-renders the sidebar on every pointer crossing). In `RowShell`, hover moved to a `useRef`; `onMouseOver`/`onMouseOut` painted `backgroundColor` on the row box and `content` on the marker `<text>` directly, and render read the same ref so React's next diff matched. Typecheck and biome passed.

**Why it did not count.** switch commit.root/sidebar read 7 / 3 (vs 6.7 / 2.7 on unchanged main). A debug run with `profileTick` in the row's hover setter read 1.9 hover calls per switch and **zero** hover-caused commits, yet commit.sidebar stayed 2.8; `useHoverFill` in the other sidebar controls never fired. So the +0.7 sidebar commit per switch is **not** hover state, and 11-26's attribution to #2173 was single-sample noise. The extra commit moves with switch.perOp.feed (bash output landing in the window, 0.7–1.1 tonight); likely a sidebar activity update from a shell writing, not a code change. Do not retry hover-as-ref for this metric.

**Owner calls:** as 11-26, minus the hover question: move commit.root/sidebar in the baseline to ~7/~3, or keep bash quiet in the switch window (e.g. wait for feed to settle) so the count stops wobbling. Still open: idle phase that waits for quiet, wider timing tolerance, whether to move the baseline on a timing-only ✓ (fourth fast-sandbox night in a row).

**Sandbox:** bun 1.3.14 from npm, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-{1228,1243}/...`.

## 2026-11-28 — idle.stateNotify / .stateListener, no-op idle rollup publish (main 641207c), landed as PR #2335

**No regression.** Both runs on main exited 1 on the idle burst only (commit.root/workspace 5, sidebar 3, frame 4, stateNotify 7, stateListener 18), with nothing else past tolerance except typing.echo 130.3 → 35 and switch.shown 170 → 83 ✓ (fast sandbox). The same burst reproduces on c43c80a, which read idle 0 last night, so it is sandbox timing, not code. Tonight's history line is run 2. Baseline not moved (not all-✓).

**What the burst is.** A temporary caller-frame `profileTick` in `createStateCell.set` put it ~5 s after TUI start: the daemon's first `engine-state` events for each fresh task, one tab-level (◌ unknown → idle tombstone, a real change) and one task-level `undefined → idle`. On a fast sandbox `boot.ready + 3 s` lands before it, so it falls inside the idle window; slower nights boot later and miss it. That is why the 11-12 "boot burst" flickers.

**Approach (counted).** In `handleOrchestratorEvent`, skip rebuilding `engineStateSig` when an idle event arrives for a task with no rollup entry (`Map.delete` on a missing key still published a fresh Map). Two runs: idle.stateNotify 7 → 4, stateListener 18 → 15; commits unchanged at 5 (the three tab tombstones still re-render); every other metric as unchanged main. PR #2335, not merged.

**Next for this burst:** the remaining commits come from three separate tab-level events; batching them, or having the daemon not send an initial idle for a tab nobody has seen busy, would be the next step (daemon slice). Owner calls from 11-13 to 11-27 still stand (idle phase that waits for quiet, timing tolerance, moving the baseline on fast-sandbox ✓).

**Sandbox:** as 11-27. Note the clone is shallow: `git fetch origin <sha>` before checking out an older commit for a bisect.

## 2026-11-29 — switch.perOp.commit.workspace / .root, terminal remount cascade (main 4897fd0), PR opened

**No regression.** Run 1 exited 1 on boot.firstFrame 1192 and switch paintRow/styled 3 (feed 0.8, the live-bash swing); run 2 exited 1 only on the idle boot burst (commit.root/workspace 5, sidebar 3, stateNotify 4, stateListener 15; #2335 landed and took stateNotify 7 → 4). Neither run's ✗ repeated in the other. typing.echo 130 → 47 ✓ is the fast sandbox again; baseline not moved. No open `perf:` issues. Tonight's history line is run 2.

**Idle burst, looked at and left:** the three remaining publishes are real tab-level `unknown → idle` tombstones, each its own socket frame ~5 s after boot, so React commits per frame. Only batching across frames (changes signal timing) or an idle phase that waits for quiet would remove it.

**Method that found the switch target (reuse it):** a temporary module imported first in `src/cli/rove.ts` that (a) installs `__REACT_DEVTOOLS_GLOBAL_HOOK__` (OpenTUI calls `injectIntoDevTools`) and logs, per commit, which function components' hook states changed vs the alternate, and (b) wraps `__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H`'s `useState`/`useReducer` setters (WeakMap-cached for identity) to log each set's call stack. Plus a `PROF:<id>` line in `countCommit`. Note the TUI runs the **development** react-reconciler under dev:sandbox. Flags-based "PerformedWork" detection is unreliable (bailed-out subtrees keep stale flags).

**Approach (counted).** Per switch TerminalSession re-keys and commits: bodyEl → geometry → pty → snapshot+grid → a no-op commit. The no-op came from `onData`/`onRecovery` replaying current values on subscribe (React renders for a same-value set right after a commit) and from `setRecovery(null)` before the synchronous replay (A → null → A). Fix: prime snapshot/cursor in the acquire effect with `setPty`, keep the grid box mounted (`visible={pty !== null}`), `useDedupedState` for snapshot/cursor/exited/recovery, skip the pre-clear when `onRecovery` exists. switch commit.workspace 6 → 5, root 6.8 → 5.7–6.0, timings unchanged. Branch `perf/nightly-2026-11-29`.

**Next on this path:** bodyEl → geometry are still two commits (ref callback, then onSizeChange measurement); the two sidebar commits per switch (click selection + Enter) look like the same state set twice.

## 2026-11-30 — switch.perOp.commit.sidebar, active-task echo no longer re-renders the host (main 6a49ac8), landed as PR #2468

**No regression.** Both runs exited 1 only on the idle boot burst (commit.root/workspace 5, sidebar 3, frame 3, stateNotify 4, stateListener 15; see 11-28/11-29), run 1 also on switch paintRow/styled 2.7 (feed 0.7, the live-bash swing). #2454 (11-29's PR) landed: switch commit.workspace 6 → 5. typing.echo 130 → 45 ✓ is the fast sandbox; baseline not moved. 13 commits since 4897fd0. No open `perf:` issues. Tonight's history line is run 2.

**What the second sidebar commit is.** Same method as 11-29 (dispatcher-wrapped setters + a stack log in `createStateCell.set`). Per switch: hover commit (sidebar+root, sometimes folded into the click), the click's selection commit (sidebar+workspace+root), then ~8 ms later the daemon's `active-task` echo of this client's own `setActiveTask`. `WorkspaceRoot` read that cell through `useDaemonState`, so the echo re-rendered the whole host, sidebar included.

**Approach (counted).** `useWorkspaceSelection` owns the subscription via a new `useAccessorWhile(state, live)` (uSES with a no-op subscribe when not live). It is live only in narrow mode, with nothing selected, or before the first pick/restore. switch commit.sidebar 2.6–2.7 → 1.8–2.0, stateListener 2 → 1; root/workspace and timings unchanged (two runs each). Branch `perf/nightly-2026-11-30`.

**Next on this path:** the remaining sidebar commit above 1 is the pointer hover (11-27: do not retry hover-as-ref; that night's zero-hover-commit reading looks wrong against tonight's traces, which show `processMouseEvent` → setState → sidebar commit before the click; worth a re-check with the trace method). bodyEl → geometry still two workspace commits.

**Sandbox:** as 11-29. Render suite on main fails 3–4 tests already (host-new-task-page ×2, row status cell, Open folder… timeout); not caused by perf work.

## 2026-12-01 — switch.perOp.commit.workspace, mount-chain nested commits (main c4d5a19), discarded

**No regression.** Run 1 exited 1 on boot.firstFrame 1148, boot.ready 3770, cli-startup 56.5; run 2 only on golden.cli-startup-ms 58.8 (limit 55.6). Not code: 25 × `bun src/cli/rove.ts --version` reads median 56.5–62.3 ms on 6a49ac8 (last night's main) and 53.4–53.5 on c4d5a19, and vt-1mb-parse read 142–196 tonight against 79 last night (slow sandbox). 17 commits since 6a49ac8, mostly web/iOS/Android. No open `perf:` issues. #2468 landed (switch commit.sidebar 2 → 1.7, stateListener 2 → 1). Tonight's history line is run 2. Baseline not moved.

**Switch commit chain, traced (ROVE_TRACE file log in RenderProfiler + TerminalSession):** click (sidebar+workspace+root; `TerminalTabs` is keyed per task and mounts with `hydrating` true, "Restoring…") → hydration done, `TerminalSession` mounts → nested-update from two layout-phase setStates (`bodyEl` ref in `useTerminalGeometry`, grid ref in `useTerminalPaint`) → `onSizeChange` tick + geometry → acquire (pty+snapshot). The fixture's tabs are engine tabs with no sessionId, so hydration really runs `discoverSessionId` on every remount (skipping the gate when no engine tab exists does nothing here; a gate skip for a live unsplit tab just moves the hydration commit, still 5).

**Approach (counted on commits, rejected on behavior).** Publish `bodyEl` only with its first size (in `measure`) and hold the grid painter in refs instead of state: no nested commit. switch commit.workspace 5 → 4.5 (three runs), root 5.8 → 5.3. But feed 0.2 → 1.1–1.4 and paintRow/styled 1.4 → 4 in every run: perf's `Enter` after the sidebar click landed in the **previous** task's shell. `useBindings` (`lib/keymap.ts`) registers and unregisters in a passive `useEffect`, so an unmounted terminal keeps its key binding (`focused=true`) until passive effects flush; on main the nested commit's sync render flushes them before the Enter arrives. Removing it exposes that window. Discarded.

**Before retrying:** unregister bindings in a layout effect (or have `dispatchKeyEvent` skip owners that unmounted) first; that is a keymap-wide change (own PR, with a test that a key right after a task switch never reaches the old terminal). The race exists on main too, only narrower. Then the 4.5 above should hold.

**Sandbox:** bun 1.3.14 from npm; Playwright wants chromium_headless_shell 1228 and 1243, the preinstalled one is at `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/` (per-file symlinks into `/tmp/pwshim/chromium_headless_shell-{1228,1243}/chrome-headless-shell-linux64/`). `rove-desktop` postinstall fails the first `bun install` (Electron download); a second `bun install --frozen-lockfile` passes.

## 2026-12-02 — switch.perOp.commit.workspace, keymap layout-phase unregister + mount-chain (main a099b81), discarded

**No regression.** Run 1 exited 1 on boot.firstFrame 1175.9 and switch paintRow/styled 3 (feed 0.9, the live-bash swing); run 2 only on the idle boot burst (commit.root/workspace 5, sidebar 3, frame 4, stateNotify 4, stateListener 15, as 11-28 to 11-30). Neither run's ✗ repeated in the other. typing.echo 130 → 43 ✓ is the fast sandbox; baseline not moved. No open `perf:` issues. Tonight's history line is run 2.

**Approach.** Did 12-01's "before retrying" step first: `useBindings` keeps its passive registration but adds a `useLayoutEffect` whose cleanup splices the registration from the stack during the unmount commit (the passive cleanup still bumps the stack version). Then re-applied 12-01's change: `useTerminalGeometry` publishes `bodyEl` from `measure` together with its first size; `useTerminalPaint` holds the painter in a ref created in the grid ref callback. Typecheck and lint passed.

**Effect.** switch commit.workspace 5 → 4.5 ✓, commit.root 5.8 → 5.3–5.4 (two runs). But paintRow/styled 1.5 → 4 ✗ and feed 1.2–1.7 in both runs, so it does not count.

**Why paintRow rose (new finding).** A temporary per-switch buffer dump in perf-measure: perf-measure's `openTask` is click **plus Enter**, and that Enter reaches a shell. On **unchanged main** it lands in the **previous** task's hidden shell on about 4 of 10 switches (perf-a gained prompts while perf-b was shown). With the keymap fix alone, the old shell no longer gets it (about 2 of 10 switches show an extra prompt; switch counts flat: workspace 5, root 5.6, paintRow 2). With both changes, the new terminal's binding is registered before the Enter arrives, so Enter goes to the **visible** shell on every switch: one extra bash prompt per switch, hence feed/paintRow/styled. That is the right shell, but it is bash work the metric then counts.

**Before retrying:** this needs an owner call on perf-measure, not more code: drop the Enter from the switch phase's `openTask` (if a click alone switches) or switch by keyboard, so the switch window measures no shell input. Then the combined diff should read workspace 4.5 with paintRow at floor. Separately, the keymap layout-phase unregister fixes a real bug on main (a key just after a task switch can reach the previous task's terminal); worth its own PR with a test.

**Sandbox:** bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243` were enough (the harness asks for 1228). `bun install --frozen-lockfile` passed first try.

## 2026-12-03 — idle.commit.root / .workspace, no-op poll setters (main 5ae3a20), landed as #2989

**No regression.** Run 1 exited 1 on golden cli-startup 76.6, daemon-connect-replay 68, vt-1mb-parse 276 (every timing 2–3× in one run, the slow sandbox) plus the idle boot burst; run 2's golden numbers were back at baseline (46.9 / 10.7 / 84.4) and it exited 1 only on the idle burst (commit.root/workspace 5, sidebar 3, frame 3, stateNotify 4, stateListener 15). typing.echo 130 → 46 ✓ is the fast sandbox; baseline not moved. 85 commits since a099b81 (40 files under `packages/rove/src`), none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**What the idle burst is now (traced).** Method: temporary log lines in `scheduleUpdateOnFiber` and `commitRoot` of the installed `react-reconciler` development build (it is what dev:sandbox runs; back it up and restore it), plus the 11-29 setter wrapper and a `createStateCell.set` stack log. The three tab tombstones arrive in two socket reads: commit 1 (selected task's tab) and commit 3 (the other two, batched). Commit 4 is a separate `row.status` event. Commit 2 is a **DefaultLane commit with no scheduled update**: `useTitleSubscriptions`' 2 s `setTitles(prev => prev)` bailed out eagerly, but React still queued the update and the next sync render turned that queued lane into one more commit. Commit 5 (~300 ms later) is `useTurnPolls`' 2 s reconcile: the first `setState(prev => prev)` after the pane re-rendered cannot bail out eagerly, so `TerminalTabs` renders and commits for nothing.

**Approach (counted).** Never call those setters with an unchanged value: `useDedupedState` takes an `equal` argument (`sameEntries` for maps), used by `useTurnPolls` (raw/live titles, turn vendors) and `useTitleSubscriptions`. Two runs: idle.commit.root/workspace 5 → 3, idle.frame 3 → 2; switch/typing counts unchanged; no timing past tolerance; harness buffers byte-identical. Branch `perf/nightly-2026-12-03`.

**Next for this burst:** the remaining three commits are real (two socket reads of tombstones, one row.status event). Any other 2 s poller that sets `prev => prev` has the same hidden cost; grep for `return prev` in setState updaters under `tui-react/`.

**Sandbox:** bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243` (the harness wants 1228). The full render suite takes over 10 minutes here; run it in the background.

## 2026-12-04 — idle.commit.sidebar, host ignores idle tab tombstones (main 2ecd4d4), PR #2742 opened

**No regression.** Both runs exited 1 on the idle boot burst (commit.root/workspace 5, sidebar 3, frame 3–4, stateNotify 4, stateListener 15; as 11-28 to 12-03; #2627 from 12-03 is still open, so root/workspace stay 5), run 2 also on switch paintRow/styled 2.7 (feed 0.5, the live-bash swing; run 1 read 2.4). typing.echo 130 → 34–40 ✓ is the fast sandbox; baseline not moved. 116 commits since 5ae3a20. No open `perf:` issues. Tonight's history line is run 2.

**Approach (counted).** The idle tab tombstones (◌ → idle) re-rendered the host because `useDaemonState` read `engineTabStatesSignal` raw; the host only passes it to the sidebar's done pulse (`completionStampOf` of the latest-at tab, or the alias tab) and to `useAttention` (non-idle tab states). New `useAccessorEqual(state, equal)` keeps the previous snapshot while `sameHostTabView` says those readers see no change. Two runs: idle.commit.sidebar 3 → 1, switch commit.sidebar 1.9 → 1.6–1.8, root 5.9 → 5.6–5.8; idle.commit.root/workspace unchanged at 5 (the workspace subtree still commits: `show-workspace` reads the selected task's tab map, plus the #2627 commits). No timing worse. New render test `host-tab-attention` pins that a tab turn end on an unselected task still toasts after a tombstone. Branch `perf/nightly-2026-12-04`.

**Next for this burst:** with #2627 and #2742 both landed, idle should read root/workspace 3, sidebar 1. The remaining workspace commits are the selected task's tombstone (`show-workspace` → `hookTabStates`; an equality there on what the workspace renders would drop one) and the `row.status` event.

**Sandbox:** as 12-03 (bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`). pre-pr's comment-free gate covers `tui-react/workspace/`: no doc comments there.

## 2026-12-05 — idle.commit.workspace, per-task row-status selector (main d0cf9b2), discarded

**No regression.** Both runs exited 1 only on the idle boot burst (commit.root/workspace 5, sidebar 3, frame 3–4, stateNotify 4, stateListener 15; as 11-28 to 12-04). #2627 and #2742 are still open, so these stay put. typing.echo 130 → 43–45 ✓ is the fast sandbox; baseline not moved. 50 commits since 2ecd4d4, mostly web/iOS/desktop; #2783 (daemon PR poller) moved nothing. No open `perf:` issues. Tonight's history line is run 2.

**Approach.** `TabStrip` and `useTabTurnState` read `useRowStatusMap()[taskId]?.tabs`, so any task's `row.status` change re-renders the selected task's strip. A `useTaskTabStatuses(taskId)` selector (identity is stable: `publish()` keeps the old `TaskStatus` when unchanged) should have dropped the idle `row.status` commit from the workspace. **Effect: none.** idle.commit.workspace stayed 5, switch commit.workspace 5, root 5.6. On main the host re-renders on every idle tombstone (until #2742 lands), and `ShowWorkspace` is unmemoized under it, so the workspace commits with root whatever its own subscriptions do. The `row.status` commit either belongs to the selected task or comes with a root render.

**Before retrying:** retry only on top of #2742 + #2627, together with the 12-04 "next" (equality on what `show-workspace` reads from `engineTabStates`). Until those land, no workspace-only subscription change can move idle.commit.workspace below idle.commit.root. Other things checked tonight and left: `overlay` 3/switch costs 0.05 ms total (mount, cols, snapshot); the daemon's `git rev-parse --show-toplevel` runs ×4 in a burst per seeded task (fixture boot, outside every metric; a shared in-flight cache in `repos.resolveRepoRoot` would cut 12 → 3 spawns but no metric sees it); the idle `ps -A` walk comes from bash tabs with new bytes (`vendor === null && lastActivityAt === now`), which is by design.

**Sandbox:** as 12-04 (bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`). First `bun install` fails on the rove-desktop Electron download; the second passes.

## 2026-12-06 — two regressions bisected; #2818's fixed as PR #2972, #2897's left for an owner call (main 38de656)

**Regression 1, reproduced (two runs): idle.commit.sidebar 3 → 7–8, idle.commit.root 5 → 9–10, idle.frame 3–4 → 7–8.** Cause: #2897 (c088415, two-line sidebar rows). Measured on its parent 5816e90 and on c088415: sidebar 3 → 8, root 5 → 10, frame 3 → 8. The second line ends in `relativeAge`, which counts seconds below a minute (`idle · 3s`). `useAgeText` subscribes to the 2 s sidebar poll clock, so every row whose activity is under 60 s old re-renders and paints every 2 s. The perf fixture is always under a minute old, so this happens all through the idle window. In real use it happens for any session active in the last minute, which means continuously while an agent is working. **Not fixed: the fix changes visible text.** Options for the owner: a coarser sidebar age below a minute ("now" or "<1m"; then the string changes once a minute and `useSyncExternalStore` bails out between changes), or keep seconds and accept one sidebar commit and frame every 2 s.

**Regression 2, reproduced: switch.perOp.overlay 3 → 6, paintRow/styled ~1.5–2.7 → 5–5.4.** Bisected d0cf9b2..5816e90 on overlay ≥ 5: first bad #2818 (3bce715, imperative terminal paint); parent a765d1d reads overlay 3. Cause: a live frame is painted on the imperative `onFrame` path, and then again by `useTerminalPaint`'s layout effect when the pane re-renders (`snapshot` now comes from `frameRef`). `overlayCursor` builds a new cursor row on every call, and the painter skips rows by identity, so each duplicate paint redraws at least that row. **Fix (counted):** both paths keep the last paint's inputs (painter, rows, effective cursor, cols, colors) and skip a paint that is identical, compared element by element; when a selection is present it always paints. Two runs: overlay 6 → 3.1/3, paintRow/styled 5 → 1.9/2.3, no timing worse, harness buffers identical except the age labels. Lint, typecheck, terminal render tests (35) and pre-pr pass. PR #2972, not merged.

**Also:** idle.spawns 0 → 1–2 shows from 096e621 onward (the bisect midpoint) and is still 2 on main; this is the bash-tab `ps` foreground walk, not looked at further. #2627 and #2742 are still open.

**Sandbox:** new this week: `vendor/opentui` is a submodule (#2830), so run `git submodule update --init --depth 1 vendor/opentui` before `bun install`, or install fails with "Workspace not found". Bisect in a separate worktree (`git worktree add --detach /tmp/biswt <sha>`); each step needs a submodule update, install and build (~4 min a step). bun 1.3.14 from npm; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`.

**2026-12-04 follow-up: PR #2742 closed, not landed (owner, 12-06).** #2917 made the sidebar read each tab's activity time (`rowActivity` returns `at`), which `sameHostTabView` ignored, so row ages would have stopped updating; #2917 also redraws only the row whose session changed, covering most of the saving. Do not retry a host-level equality on `engineTabStatesSignal` that drops `at`; measure idle.commit.sidebar again on a main that has #2917 first.

## 2026-12-07 — idle.spawns / switch.perOp.spawns, daemon foreground walk through /proc (main 9133501), landed as #3020

**No regression.** Both runs exited 1 only on the idle burst: commit.sidebar/root 7–8, frame 6–7 (#2897's per-second sidebar age, bisected 12-06, still an owner call), commit.workspace 3 (down from 5: #2989 landed #2972 + #2627 together), stateNotify 4, stateListener 15, spawns 2. switch overlay 3 and paintRow 1.3–2.2 confirm #2972's fix is on main. typing.echo 130 → 41 ✓ is the fast sandbox; baseline not moved. 44 commits since 38de656; none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Approach (counted).** The idle/switch spawns were the daemon's `foregroundEngines` (`packages/rove/src/core/daemon-runtime.ts`) calling `psSnapshot`, i.e. `ps -o tty= -p …` then `ps -t <ttys>` per walk; the activity observer walks every bash tab with new bytes. It now calls `descendantSnapshot` (the `/proc` subtree reader from #1325, already used by the TUI), with the same `ps` fallback. Three runs: idle.spawns 2 → 0, switch.perOp.spawns 0.2 → 0; commits/frames unchanged; no timing worse (switch.shown 92–119 vs main 100–107). Run b read switch paintRow 2.6 ✗ with feed 0.5 (the live-bash swing); runs a/c 2.3/1.4. Daemon socket suite (190 files), proc-descendants tests, lint, typecheck, pre-pr pass. Branch `perf/nightly-2026-12-07`.

**Next:** all spawns in the measured windows are now 0 on Linux. Other `psSnapshot` callers (`rove-api` runtime-tabs / handlers-inspect / engine-admission, `rove-bridge` batch-tabs, `dispatch-provenance`) are in other packages and off the measured paths; moving them to `/proc` would need `descendantSnapshot` in rove-core. The remaining idle burst is #2897 (owner call) plus real tombstones.

**Sandbox:** as 12-06 (bun 1.3.14 from npm; `git submodule update --init --depth 1 vendor/opentui` before install; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`). `bun install --frozen-lockfile` passed first try.

## 2026-12-08 — notes, no attempt (main 3f15d12)

**No regression.** Both runs exited 1 only on the idle burst: commit.sidebar/root 9 then 7, frame 9 then 7, commit.workspace 3, stateNotify 4, stateListener 15 (run 1 also boot.firstFrame 1063, the cold-sandbox first boot; run 2 read 493). idle.spawns 2 → 0 confirms #3020 is on main. switch commit.root 5.8 / workspace 5 / sidebar 1.8, overlay 3, paintRow 1.8; typing at floor. typing.echo 130 → 44 ✓ is the fast sandbox; baseline not moved. 109 commits since 9133501 (main was force-updated tonight; 9133501 is still an ancestor), none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Idle burst, traced again (temporary `ROVE_STATE_TRACE` stack log in `createStateCell.set`, passed through `visual-fixture.ts`; reverted).** Per second: the sidebar commits once every 2 s (secs 3, 5, 9, 11, 13, 15: #2897's seconds-precision row age, still an owner call), plus one 3-commit burst ~2 s into the window: three tab `engine-state` idle tombstones (one per seeded task; first in its own socket read, the other two 7 ms later in one read: 2 commits) and the daemon's debounced (`PUBLISH_DEBOUNCE_MS` 40) `row.status` publish 27 ms later (1 commit, 9 listeners). The tombstones come from per-tab `ActivityLapseWatchdog` timers (`rove-daemon/src/daemon/activity-lapse.ts`), each armed separately with an async liveness probe, so they fire a few ms apart.

**Why no attempt.** The only levers left are (a) aligning lapse deadlines to a coarse tick so clustered lapses share one socket write (saves at most 1 commit, only when tabs were active together, i.e. mostly the fixture; delays idle transitions), (b) coalescing engine-state on the client across socket reads (latency change for every reader), (c) sending `row.status` in the same write as the engine-state that caused it (daemon protocol change). None is worth a nightly PR on its own. Switch-path work is still blocked on the 12-02 owner call (drop the Enter from perf-measure's `openTask`).

**Sandbox:** as 12-07 (bun 1.3.14 from npm; clone is shallow, `git fetch --deepen=300 origin main` to reach the last history commit; `git submodule update --init --depth 1 vendor/opentui`; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`). `bun install --frozen-lockfile` passed first try with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`.

## 2026-12-09 — notes, no attempt (main c9bdab4)

**No regression.** Three runs, all exit 1 on the idle burst only plus the switch paintRow swing: idle commit.sidebar/root 8/7/7, frame 8/7/7, commit.workspace 3, stateNotify 4, stateListener 15 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-08). switch paintRow/styled 2.6 / 3.3 / 2.2 with feed 1.0 / 0.9 / 0.7: the perf-measure `openTask` Enter reaching a shell (12-02), not code. 62 commits since 3f15d12 are bots/web/connectors/quota; none touch the terminal, keymap, workspace or switch path. switch commit.root 5.7–6.1, workspace 5, sidebar 1.7–2.1, overlay 3, spawns 0; typing.echo 130 → 34 ✓ is the fast sandbox; baseline not moved. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Every count left above floor is behind an open owner call: idle/typing sidebar commits are #2897's per-second age (12-06), switch commits/paints are behind the `openTask` Enter (12-02), and the tombstone burst levers (12-08 a–c) were judged not worth a PR. The 12-03 follow-up (setState `prev => prev` updaters under `tui-react/`) finds nothing left.

**Sandbox:** as 12-08 (bun 1.3.14 from npm; `git submodule update --init --depth 1 vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile`; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`). Note the routine prompt still says `packages/kobe*`; the packages are `packages/rove*`.

## 2026-12-10 — notes, no attempt (main 7061c89)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7/7, frame 7, commit.workspace 2 then 3, stateNotify 4, stateListener 15, spawns 0 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-09). switch commit.root 5.8, workspace 5, sidebar 1.8, overlay 3, paintRow 1.1, spawns 0; typing at floor. Timings all slower than 12-09 including the CPU-only goldens (vt-1mb-parse 59 → 101 ms, cli-startup 22 → 35 ms) on run 1: a slower sandbox, not code; still under baseline. typing.echo 130 → 47–49 ✓ and boot.ready 2474 → 1160 ✓ are the fast sandbox; baseline not moved. 7 commits since c9bdab4 (hooks, docs, api, usage, dev-sandbox); in packages/rove/src only cli/index-commands, quota-pool-dialog and conflict-prompt, none on the measured paths. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged from 12-09: idle/typing sidebar commits are #2897's per-second age (12-06 owner call), switch commits/paints are behind the `openTask` Enter (12-02 owner call), and the tombstone-burst levers (12-08 a–c) were judged not worth a PR.

**Sandbox:** as 12-09, plus: Playwright in `rove-harness` asks for rev 1228 while a bare `bun -e` launch from that dir asks for 1243, so both dir symlinks are needed. `bun install` failed once on the `rove-desktop` postinstall and passed on a plain re-run.

## 2026-12-11 — notes, no attempt (main 5a091c2)

**No regression.** Two runs, both exit 1. Run 1: idle commit.sidebar/root 6, frame 6 (no tombstone burst that run), boot.firstFrame 1095 (the cold first boot; run 2 read 681). Run 2: idle commit.sidebar/root 8, frame 8, commit.workspace 3, stateNotify 4, stateListener 15 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-10), switch paintRow/styled 3.4 with feed 0.7 (the `openTask` Enter swing, 12-02). switch commit.root 5.8–6.2, workspace 5, sidebar 1.8–2.2, overlay 3, spawns 0; typing at floor. typing.echo 130 → 45–50 ✓ and boot.ready 2474 → 1244 are the fast sandbox; baseline not moved. 5 commits since 7061c89 (update check, brand wordmark, worktree init marker); none on the measured paths. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged from 12-09/12-10: every count above floor is behind an open owner call (#2897 sidebar age, 12-06; `openTask` Enter, 12-02) or the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-10 (bun 1.3.14 from npm; `git submodule update --init --depth 1 vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile`, first try; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`).

## 2026-12-12 — switch.perOp.commit.root drift bisected to #3226, fixed as PR #3287 (main 6884a5a)

**No regression past tolerance.** Two runs, both exit 1 on the idle burst only (commit.sidebar/root 8/7, frame 8/7, commit.workspace 3, stateNotify 4, stateListener 15: #2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-11); run 1 also boot.firstFrame 1012 (cold first boot; run 2 read 497). typing.echo 130 → 44 ✓ and boot.ready 2474 → 1055 ✓ are the fast sandbox; baseline not moved. No open `perf:` issues. Tonight's history line is run 2.

**Drift inside tolerance, bisected.** switch.perOp.commit.root read 6.8 / 6.7 against 5.6–6.1 every night since 11-30 (limit is 7, so no ✗). 5a091c2 re-measured at 5.8. `git bisect run` over 75 commits (~1 min a step): first bad bdb87010 (#3226, session handoff review), parent 5.8. Cause: `useQuickFork` (`tui-react/workspace/quick-fork.ts`) gained `useEffect(() => setPending(v => v?.taskId === selectedId ? v : null), [selectedId])`; with nothing pending the updater returns the same `null`, but a functional update queued after a render cannot bail out eagerly (as 12-03), so the host renders and commits once more per switch, above the sidebar/workspace profilers. **Fix (counted):** read `pending` through `useLatest` and call `setPending(null)` only when a prompt is pending for another task. Two runs: commit.root 6.7–6.8 → 5.7 / 5.9, workspace 5, sidebar 1.7–1.9, timings flat; paintRow 2.6 in one run with feed 0.5 (the `openTask` Enter swing). Lint, typecheck, quick-fork / continue-fork-flow / workspace-selection tests pass. PR #3287, not merged.

**Watch for:** any new `setX(prev => same ? prev : …)` in an effect keyed on `selectedId` costs one host commit per switch; guard it with the current value instead.

**Sandbox trap (new):** `git bisect run` exports `GIT_DIR`, and the perf fixture's `seedGitRepo` then writes into the real repo: `core.bare=true` and `user.name/email = rove visual` in the shared config, a `fixture` commit on new branches `perf-a` / `visual-fixture`, and fixture worktrees registered under the bisect worktree. Put `unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_COMMON_DIR` at the top of the bisect script. (Repaired tonight: config restored, the two fixture branches and worktrees removed, bisect redone.) pre-pr's rove-web suite has 3 failures on main itself (`new-session-reload.test.ts` and two more), unrelated.

**Sandbox:** as 12-11 (bun 1.3.14 from npm; `git submodule update --init --depth 1 vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile`, first try; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243`).

## 2026-12-13 — switch.perOp.feed / .paintRow, keymap unregisters in the unmount commit (main 05e89dc), discarded (counts flat; the bug fix is the owner's call)

**No regression.** Two runs on main, both exit 1. Both had the usual idle burst (commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15: #2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-12). Run 1 also read switch paintRow/styled 3.1 with feed 1.0 (the `openTask` Enter swing, 12-02); run 2 read 2.0 with feed 0.3. switch commit.root 5.9 confirms #3287 landed (6.7 → 5.9), workspace 5, sidebar 1.9, overlay 3, spawns 0; typing at floor. typing.echo 130 → 35 ✓ and boot.ready 2474 → 782–1088 ✓ come from the fast sandbox; baseline not moved. 129 commits since 6884a5a. The ones under rove/src, rove-daemon or rove-core are bots, web, engine, history paging and themes, and none of them moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Approach.** This is 12-02's standalone keymap fix. `useBindings` (`tui-react/lib/keymap.ts`) gained a `useLayoutEffect` whose cleanup removes the owner's registration from `stack` during the unmount commit. The id is kept in a ref that the passive effect sets, and the passive cleanup still removes it and bumps the version. New render test `test/render/keymap-unmount-key.test.tsx`: a key pressed in a microtask right after a switch commit (before passive effects flush) must not reach the owner that just unmounted. It fails on main (`hits` = `["a"]`) and passes with the fix. biome, `tsc` and 35 keymap-related render tests pass.

**Effect: none on counts.** Two runs: switch feed 0.6 / 0.4, paintRow/styled 2.2 / 2.0, commit.root 6.2 / 5.8, workspace 5, sidebar 2.2 / 1.8, timings flat (switch.shown 100 / 83). Main read feed 1.0 / 0.3 and paintRow 3.1 / 2.0 tonight, so the difference is inside the `openTask` Enter noise. 12-02 predicted this: on its own, the fix only stops the Enter landing in the *old* shell. The new terminal's binding still registers in a passive effect, so the Enter lands nowhere or in the new shell.

**Not committed:** the commit step was blocked in the sandbox, and the routine discards an attempt that does not count. The diff is small. Add `const registrationId = useRef<number | null>(null)`, then `useLayoutEffect(() => () => { const i = stack.findIndex((r) => r.id === registrationId.current); if (i >= 0) stack.splice(i, 1) }, [])`, then `registrationId.current = reg.id` after `insertRegistration`. It is a real user-facing bug fix (a key typed right after a session switch can reach the terminal you just left) and is worth a hand-made PR.

**Next:** unchanged. Every count above floor waits on an owner call: #2897's sidebar age (12-06), dropping the Enter from perf-measure's `openTask` (12-02), or the tombstone-burst levers (12-08 a–c). With the Enter dropped, 12-01's mount-chain change plus this keymap fix should read switch commit.workspace 4.5.

**Sandbox:** as 12-12, plus: `vendor/opentui` needs `git submodule update --init vendor/opentui` before `bun install`. The preinstalled `/opt/pw-browsers/chromium_headless_shell-1243` already has the `chrome-headless-shell-linux64/` layout, so a dir symlink is enough for both `chromium_headless_shell-1228` and `-1243` under `/tmp/pwshim`.

## 2026-12-14 — notes, no attempt (main 839288c)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 8 then 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-13). switch commit.root 5.8 / 5.7 (#3287 still holding), workspace 5, sidebar 1.8 / 1.7, overlay 3, paintRow 2.1 / 2.0 with feed 0.5 / 0.2, spawns 0; typing at floor. typing.echo 130 → 42 / 40 ✓ and boot.ready 2474 → 1287 / 945 are the fast sandbox; baseline not moved. 63 commits since 05e89dc (linear; the "forced update" on fetch is only the shallow clone). The ones under rove/src, rove-daemon or rove-core are bots (#3446, #3477), web terminal (#3460, #3464, #3470) and a Changes-tree fix (#3433); none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged from 12-09 to 12-13: every count above floor waits on an owner call (#2897 sidebar age, 12-06; `openTask` Enter in perf-measure, 12-02; keymap unmount fix as a hand PR, 12-13) or on the tombstone-burst levers judged not worth a PR (12-08 a–c). The 12-13 keymap fix is still not on main.

**Sandbox:** as 12-13. `git submodule update --init vendor/opentui` before install; first `bun install` fails on the rove-desktop postinstall, the re-run passes; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243` (the harness asks for 1228). Clone is shallow: `git fetch --unshallow origin main` before comparing with the last history commit.

## 2026-12-15 — notes, no attempt (main 2b9bf9d)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 8, frame 7 then 8, commit.workspace 3, stateNotify 4, stateListener 15 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-14). switch commit.root 6, workspace 5, sidebar 2, overlay 3, paintRow 2.3 with feed 0.7 (the `openTask` Enter swing), spawns 0; typing at floor. typing.echo 130 → 45 / 48 ✓ and boot.ready 2474 → 1161 ✓ are the fast sandbox; baseline not moved. 68 commits since 839288c, almost all bots/web/routines (#3497–#3544), plus #3035 (branch prefix) and #2619 (layerfs); none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged from 12-09 to 12-14: every count above floor waits on an owner call (#2897 sidebar age, 12-06; `openTask` Enter in perf-measure, 12-02; keymap unmount fix as a hand PR, 12-13, still not on main) or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-14. `git submodule update --init vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-12-16 — notes, no attempt (main 8b042cb)

**No regression.** Two runs, both exit 1 on the idle burst. Run 1 read idle commit.sidebar/root 10, frame 8, plus switch paintRow/styled 2.7 with feed 0.8 (the `openTask` Enter swing, 12-02). Run 2 read commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15. That is #2897's seconds-precision sidebar age plus the tab tombstones, the same as 12-06 to 12-15. switch commit.root 6, workspace 5, sidebar 2, overlay 3, spawns 0; typing at floor. typing.echo 130 → 41 ✓ and boot.ready 2474 → 1274 come from the fast sandbox, so the baseline was not moved. 15 commits since 2b9bf9d (#3543–#3559). All are bots, web or iOS, plus `perf(web)` #3552, which is off the TUI paths. None moved a count. No open issues of any kind. Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09. Every count above floor waits on an owner call: #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), and the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` cleanup still absent from `tui-react/lib/keymap.ts`). The tombstone-burst levers (12-08 a–c) were judged not worth a PR.

**Sandbox:** as 12-15. `git submodule update --init vendor/opentui`; the first `bun install --frozen-lockfile` failed on the rove-desktop postinstall and the re-run passed; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243` (`chrome-linux/` does not exist there, so the per-file symlink recipe in the routine prompt does not apply).

## 2026-12-17 — notes, no attempt (main cedb944)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-16). switch commit.root 5.8, workspace 5, sidebar 1.8, overlay 3, paintRow 1.9 with feed 0.2, spawns 0; typing at floor. typing.echo 130 → 34 / 44 ✓ and boot.ready 2474 → 1182 / 915 ✓ are the fast sandbox; baseline not moved. 50 commits since 8b042cb (#3596–#3656): bots, inbox/webhooks, web, iOS, desktop, plus `perf` #3620 / #3630 (web, bridge, daemon hot paths) and refactors #3600 / #3605 (import cycles, layering); none moved a TUI count. No open `perf:` issues (open issues are all `[hold]` feature requests). Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-16. `git submodule update --init vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-12-18 — notes, no attempt (main f51a7c3)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-17). switch commit.root 5.8, workspace 5, sidebar 1.8, overlay 3, paintRow 2.5 with feed 0.8 (the `openTask` Enter swing, 12-02), spawns 0; typing at floor. typing.echo 130 → 40 / 41 ✓ and boot.ready 2474 → 1206 / 956 ✓ are the fast sandbox; baseline not moved. 7 commits since cedb944 (#3657–#3663): iOS/Android parity routines, docs, and #3657 (browser UX, web/desktop); none on the TUI paths. No open `perf:` issues (open issues are all `[hold]` feature requests). Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-17. `git submodule update --init vendor/opentui`; first `bun install --frozen-lockfile` failed on the rove-desktop postinstall, the re-run passed; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243` (forgetting `PLAYWRIGHT_BROWSERS_PATH=/tmp/pwshim` fails at launch asking for 1228 under `/opt/pw-browsers`).

## 2026-12-19 — notes, no attempt (main ee58e88)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-18). switch commit.root 5.6, workspace 5, sidebar 1.6, overlay 3, paintRow 2 with feed 0.4, spawns 0; typing at floor. typing.echo 130 → 35 ✓ and boot.ready 2474 → 954 / 865 ✓ are the fast sandbox; baseline not moved. 55 commits since f51a7c3; the ones under rove/src, rove-daemon or rove-core are web/bot chat fixes (#3713–#3724), bot record writes (#3711), usage dating (#3707), worker reports (#3708) and the new-session page's per-engine model recall (#3710); none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-18. `git submodule update --init vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-12-20 — notes, no attempt (main 8ff1951)

**No regression.** Two runs, both exit 1. Both had the idle burst: commit.sidebar/root 8 then 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 15 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-19). Run 2 also read switch paintRow/styled 2.8 with feed 0.6, the `openTask` Enter swing (12-02); run 1 read 2.0 with feed 0.4. switch commit.root 5.3 / 5.9, workspace 5, sidebar 1.3 / 1.9, overlay 3, spawns 0; typing at floor. typing.echo 130 → 40 / 35 ✓ and boot.ready 2474 → 1341 / 957 are the fast sandbox; baseline not moved. 29 commits since ee58e88; the ones under rove/src, rove-daemon or rove-core are machines/relay pairing (#3738, #3744, #3745), LayerFS mounts (#3751, #3753), bots lock (#3735) and web chat fixes (#3728, #3733, #3739); none moved a count. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-19. `git submodule update --init --recursive` before `bun install --frozen-lockfile` (passed first try); `/tmp/pwshim/chromium_headless_shell-1243/chrome-headless-shell-linux64/` per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-linux/*` plus `chrome-headless-shell -> headless_shell` worked, and `-1228` as a dir symlink.

## 2026-12-21 — notes, no attempt (main dc2b398)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 8, frame 8, commit.workspace 3, stateNotify 4, stateListener 15 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-20). switch commit.root 5.9, workspace 5, sidebar 1.9, overlay 3, paintRow 1.6 / 1.2 with feed 0.5 / 0.2, spawns 0; typing at floor. typing.echo 130 → 42 / 48 ✓ and boot.ready 2474 → 1151 / 1173 ✓ are the fast sandbox; baseline not moved. 3 commits since 8ff1951; the only one under rove/src, rove-daemon or rove-core is #3754 (relay-paired machine keeps one connection), off the measured paths. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-20. `git submodule update --init --recursive`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; `/tmp/pwshim/chromium_headless_shell-{1228,1243}` dir symlinks → `/opt/pw-browsers/chromium_headless_shell-1243`.

## 2026-12-22 — notes, no attempt (main 094822a)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 8, frame 8, commit.workspace 3, stateNotify 4, stateListener 15 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-21). switch commit.root 6, workspace 5, sidebar 2, overlay 3, paintRow 2.1 / 1.8 with feed 0.5 / 0.6, spawns 0; typing at floor. typing.echo 130 → 43 / 44 ✓ and boot.ready 2474 → 1125 / 951 ✓ are the fast sandbox; baseline not moved. 65 commits since dc2b398; the ones under rove/src, rove-daemon or rove-core are web/sessions features (#3804–#3826), daemon/cli perf (#3771, #3780, #3786, #3788) and refactors (#3773, #3779, #3783, #3793); none moved a TUI count. No open `perf:` issues (open issues are all `[hold]` feature requests). Tonight's history line is run 2.

**Why no attempt.** Unchanged since 12-09: every count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-21. `git submodule update --init vendor/opentui`; `bun install --frozen-lockfile` passed first try; `/tmp/pwshim/chromium_headless_shell-1243` dir symlink alone is not enough, the harness launches 1228, so add `-1228` too.

## 2026-12-23 — notes, no attempt (main 8422953)

**No regression.** Two runs, both exit 1. Both had the idle burst: commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-22). idle.stateListener read 16 in both runs, against 15 every night since 11-29: one more listener woken by one of the 4 notifies. That is inside tolerance and was not bisected; if it climbs again, look at the session-waiting state work (#3832, #3842, #3861) first. Run 2 also read switch paintRow/styled 2.7 with feed 1.1, the `openTask` Enter swing (12-02); run 1 read 2.5 with feed 0.9. switch commit.root 5.6 / 5.9, workspace 5, sidebar 1.6 / 1.9, overlay 3, spawns 0; typing at floor. typing.echo 130 → 35 / 32 ✓ and boot.ready 2474 → 1002 / 846 ✓ come from the fast sandbox; baseline not moved. 42 commits since 094822a. The ones under rove/src, rove-daemon or rove-core are session/machines fixes (#3830–#3873), search (#3855, #3859), daemon git-status perf (#3869) and the sidebar highlight fix (#3864). None moved a count past tolerance. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor is waiting on an owner call. Those are #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02) and the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` is still missing from `tui-react/lib/keymap.ts`). The tombstone-burst levers (12-08 a–c) were judged not worth a PR.

**Sandbox:** as 12-22. `git submodule update --init vendor/opentui`; `bun install --frozen-lockfile` passed first try. `/opt/pw-browsers/chromium_headless_shell-1243` matches a bare `bun -e` launch, but the harness asks for 1228. Per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into `/tmp/pwshim/chromium_headless_shell-1228/chrome-headless-shell-linux64/` worked, plus an `INSTALLATION_COMPLETE` marker. The prompt's `chrome-linux/` path does not exist.

## 2026-12-24 — notes, no attempt (main b50b097)

**No regression.** Two runs, both exit 1. Both had the idle burst: commit.sidebar/root 8 then 7, frame 8 then 7, commit.workspace 3, stateNotify 4, stateListener 16 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-23; stateListener holds at 16 for a second night). Run 1 also read golden.park-heap-reclaim-pct-min 76.4 against 106–110 every night; run 2 read 106.5, so it is GC timing noise in the park probe, not code. Run 2 read switch paintRow/styled 2.6 with feed 0.7 (the `openTask` Enter swing, 12-02). switch commit.root 5.8, workspace 5, sidebar 1.8, overlay 3, spawns 0; typing at floor. typing.echo 130 → 44 ✓ and boot.ready 2474 → 902 ✓ are the fast sandbox; baseline not moved. 160 commits since 8422953; the ones under rove/src, rove-daemon or rove-core are mods/spaces (#4021–#4036, including the terminal sidebar listing spaces, #4027), daemon session/handoff fixes (#3970–#4024) and daemon perf (#3985, #3988); none moved a TUI count. No open `perf:` issues (open issues are all `[hold]` feature requests). Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-23. `git submodule update --init vendor/opentui`; `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243` were enough. Prompt still says `packages/kobe*`; the packages are `packages/rove*`.

## 2026-12-25 — notes, no attempt (main 9419a47)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7, frame 7, commit.workspace 3, stateNotify 4, stateListener 16 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-24; stateListener holds at 16 for a third night). switch commit.root 5.9, workspace 5, sidebar 1.9, overlay 3, paintRow 2.2 with feed 0.8 (the `openTask` Enter swing, 12-02), spawns 0; typing at floor. typing.echo 130 → 33 / 32 ✓, switch.shown 170 → 83 / 78 ✓ and boot.ready 2474 → 892 ✓ come from the fast sandbox; baseline not moved. 50 commits since b50b097; the ones under rove/src, rove-daemon or rove-core are bots (#4176–#4178), workflows (#4147, reverted #4171, relanded #4172), TUI branch pick and i18n layout (#4175, #4144), daemon git-status work (#4151, #4155) and engine start/send (#4137, #4154, #4160); none moved a TUI count past tolerance. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-24. `git submodule update --init vendor/opentui` is no longer enough: the root workspaces now include `vendor/relay-kit/packages/core`, so run `git submodule update --init --recursive` before `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` (then passed first try). Dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243` were enough. Prompt still says `packages/kobe*`; the packages are `packages/rove*`.

## 2026-12-26 — notes, no attempt (main c9fa0c0)

**No regression.** Two runs, both exit 1. Both had the idle burst: commit.sidebar/root 8 then 7, frame 8 then 6, commit.workspace 3, stateNotify 4, stateListener 16 (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-25; stateListener holds at 16 for a fourth night). Run 1 also read golden.park-heap-reclaim-pct-min 81.6 against 109.2; run 2 did not flag it, so it is the park probe's GC timing noise again (as 12-24). switch commit.root 5.5, workspace 5, sidebar 1.5, overlay 3, paintRow 1.5 with feed 0.4, spawns 0; typing at floor. typing.echo 130 → 38 / 45 ✓ and boot.ready 2474 → 881 ✓ come from the fast sandbox; baseline not moved. 62 commits since 9419a47 (the clone is 50 deep, so `git fetch --deepen=100 origin main` was needed to see that 9419a47 is an ancestor; main was not rewritten). The ones under rove/src, rove-daemon or rove-core are bots (#4182–#4234), sharing (#4226, #4228), daemon session/reminder fixes (#4203–#4222), the TUI model/effort picker (#4185) and engine-note filtering (#4238); none moved a TUI count past tolerance. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** as 12-25. `git submodule update --init --recursive`, `ELECTRON_SKIP_BINARY_DOWNLOAD=1 bun install --frozen-lockfile` passed first try; dir symlinks `/tmp/pwshim/chromium_headless_shell-{1228,1243}` → `/opt/pw-browsers/chromium_headless_shell-1243` were enough.

## 2026-12-27 — notes, no attempt (main d0d3176)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 7, frame 6, commit.workspace 3, stateNotify 4, stateListener 16 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-26; stateListener at 16 for a fifth night). switch commit.root 6.1 / 5.8, workspace 5, sidebar 2.1 / 1.8, overlay 3, paintRow 1.5 with feed 0.3, spawns 0; typing at floor. typing.echo 130 → 49 / 52 ✓ is the fast sandbox; boot.ready 2474 → 1491 / 1400 and switch.shown 170 → 133 / 118 also improved but are within tolerance. golden.park-heap-reclaim-pct-min read 106.2 (no GC noise tonight). Baseline not moved. 93 commits since c9fa0c0 (the fetch reported a forced update only because the local ref was shallow; c9fa0c0 is an ancestor). The ones under rove/src, rove-daemon or rove-core are machines/relay (#4284, #4331, #4247), bots (#4253–#4308), web Browser panel (#4326, #4327), engine fixes (#4250–#4322) and TUI fixes (#4241, #4242, #4249, #4261); none moved a TUI count past tolerance. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** `git submodule update --init vendor/opentui vendor/relay-kit` then `bun install --frozen-lockfile` passed. Playwright here asked for both `chromium_headless_shell-1243` (the /opt/node-tools copy) and `-1228` (the repo's); dir symlinks of both to `/opt/pw-browsers/chromium_headless_shell-1243` were enough.

## 2026-12-28 — notes, no attempt (main bfed6b8)

**No regression.** Two runs, both exit 1 on the idle burst only: idle commit.sidebar/root 8, frame 8 / 7, commit.workspace 3, stateNotify 4, stateListener 16 in both (#2897's seconds-precision sidebar age plus the tab tombstones, as 12-06 to 12-27; stateListener at 16 for a sixth night). switch commit.root 5.8, workspace 5, sidebar 1.8, overlay 3, paintRow 1.7 with feed 0.5, spawns 0; typing at floor. typing.echo 130 → 44 / 46 ✓ and boot.ready 2474 → 1102 / 1110 ✓ come from the fast sandbox; baseline not moved. golden.park-heap-reclaim-pct-min 106.4 in both. 37 commits since d0d3176; the ones under rove/src, rove-daemon or rove-core are TUI new-session/welcome fixes (#4367, #4371, #4372), engine start/permission fixes (#4347, #4352, #4370), web spaces and sharing (#4363, #4364, #4374), Daytona machines (#4334) and layerfs (#4344); none moved a TUI count past tolerance. No open `perf:` issues. Tonight's history line is run 2.

**Why no attempt.** Same as every night since 12-09: each count above floor waits on an owner call — #2897's sidebar age (12-06), the `openTask` Enter in perf-measure (12-02), the keymap unmount fix as a hand PR (12-13; `useLayoutEffect` still absent from `tui-react/lib/keymap.ts`) — or on the tombstone-burst levers judged not worth a PR (12-08 a–c).

**Sandbox:** `git submodule update --init vendor/opentui vendor/relay-kit`, then `bun install --frozen-lockfile` passed. Playwright asked for `chromium_headless_shell-1243` on a bare launch and `-1228` from the harness; per-file symlinks of `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/*` into both were enough.
