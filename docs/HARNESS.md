# Harness and verification contract

Tests prove behavior at the narrowest reliable boundary, then add black-box
coverage where packaging, process lifetime, terminal IO, or filesystem state
matters.

## Test tracks

- `bun run test:fast` — Vitest unit/integration tests outside daemon socket,
  render, and behavior directories.
- `bun run test:socket` — real Unix-socket daemon and PTY Host lifecycle tests.
- `bun run test:render` — opentui render tests.
- `bun run test:behavior` — built-CLI black-box tests.
- `bun run test` — the package's required fast + socket aggregate.

The render track is a required CI/release gate, split by platform: Linux runs
every file except those listed in `test/render-linux-known-failing.txt`, and
macOS runs exactly that list plus the PTY half. It uses Bun's native
OpenTUI renderer to mount `.tsx` components and React-owning hooks and assert on
real frames; it enforces no line-coverage floor. The separate required visual gate
runs the committed browser journey on Linux, which compiles node-pty and can
create a real PTY in the hosted environment. Vitest remains the fast/unit
track; it does not pretend Node can execute OpenTUI components.

## Harness terminal lifetime

The PTY sidecar keeps a disconnected terminal for ten minutes. Reconnecting
within that window attaches to the same process and replays its scrollback.
After the last socket leaves and the grace expires, the sidecar kills the
terminal's session. Explicit close and sidecar shutdown use the same cleanup.
POSIX cleanup includes background process groups in that session, but preserves
services that detach into another session, such as the shared daemon and PTY
host. Linux uses session IDs; macOS uses the controlling terminal because its
`ps sess` field is masked. PPID ancestry alone does not establish ownership.

Windows delegates to node-pty's console cleanup, without `taskkill /T`, so a
service launched into a separate console survives. The Windows detached
launcher's direct-spawn fallback stays in the parent's console and still ends
with that console, as documented by `spawnDetachedDaemon`. It does not provide
independent service lifetime.

`dev.ts` closes the sidecar's private parent pipe and waits for it to exit.
The sidecar closes its servers and lets node-pty's asynchronous console cleanup
drain. The parent watcher remains a fallback for other launchers. A hard kill
of the sidecar itself cannot execute shutdown handlers.

Run `bun run test test/pty-tree-lifecycle.test.mjs` in `packages/rove-harness`
on macOS or Linux to exercise a real PTY and WebSocket with an advanced grace
clock. The test verifies reconnect survival, session cleanup after expiry,
and detached-service survival. `test/pty-sidecar-shutdown.test.mjs` drives the
actual sidecar through explicit close and parent-pipe shutdown. CI runs it on
Linux and Windows.

## Web terminal capabilities

`bun run term:caps` in `packages/rove-harness` builds rove-web, starts a throwaway
home and `rove --web`, and opens a session whose command is
`e2e/term-probe.py` in Chromium, so every answer goes daemon → bridge → page and
back. It checks DA1, CSI 14t/16t, DECRQM for the modes Ghostty 1.3.1 reports and
the column width of emoji, ZWJ families, flags and skin tones against Ghostty's,
and exits 1 on any mismatch. Run it after touching `packages/rove-web/src/ghostty/`,
`term-replies.ts` or the daemon's `terminal-modes.ts`; CI does not run it.

`bun run term:bench` runs the same page as a manual benchmark: DSR round trips,
and for each of plain text, truecolor, CJK + emoji and operator-heavy code the time
from the first write until the DSR sent after the last byte is answered. That is
the end-to-end number: the PTY host has no back pressure, so a tool that only times
the writes measures how fast the host drains the PTY. Note the load average it
prints next to the numbers; compare runs only at similar load. `--card` leaves a
screenshot of the ligature and grapheme lines in `.scratch/term-caps/card.png`.

## PR screenshot evidence

Every PR changing Rove TUI or harness source keeps the template's `## UI evidence`
section, including bug fixes, behavior-only fixes and refactors. Capture the
before state before editing and the after state with the same 1280×800 viewport,
fixture and theme through `/harness` → xterm.js → PTY sidecar → real OpenTUI.
For a new surface, capture the previous entry point as Before.

Embed distinct `![Before](https://...)` and `![After](https://...)` images and
fill in `Capture:`, `Viewport:`, `Fixture:` and `Theme:`. Use durable image URLs
in the PR, not local paths or an expiring review-board URL. For remote review,
publish both states on one share-server series board as well.

PR images, for the web client too, never go into the repository's files. Open each one,
check that it shows no real computer name, account, home path or token, then run:

```bash
node scripts/pr-images.mjs <name> before.png after.png --checked
```

It pushes the images under `refs/pr-images/<commit>`, which belongs to no branch and which
a normal clone does not download, and prints Markdown that names the commit. A copy stays in
`rove-pr-images/` beside the main checkout (`ROVE_PR_IMAGES_DIR` changes that). Without
push access, drag the images into the description on GitHub. An image the docs or a README
show goes in the matching `docs/assets/` folder instead.
`test/architecture/no-pr-images-in-git.test.ts` fails when the old folders come back.

The evidence check covers `packages/rove/src/tui/`,
`packages/rove/src/tui-react/` and `packages/rove-harness/src/`, including deleted
or renamed files. `bun run pre-pr -- --body-file <body>` runs it against the body
you will open the PR with; `pr-gates.yml` runs it on others' PRs, and by hand on a PR's current
description. A change
that cannot move a frame (a dropped import, a type moved to another module) may
instead carry one `ui-evidence: none — <reason>` line; the reason is what the
reviewer judges.
It checks image references and capture metadata, not image authenticity or
whether the changed behavior is visible. Review the actual images before merge;
a passing render test or generic visual journey does not replace these captures.

rove-web changes are not covered by this check. For them, `bun run tour --compare main --share`
shoots every web screen on both builds and publishes only the ones that changed; link that page in
the PR ([`agents/dev-loop.md`](agents/dev-loop.md) § Screenshot tour).

## Golden ground truth

Some behavior is a table, not a sentence. Where a surface has a state
VOCABULARY — a priority ladder, a glyph set, a layout that must hold across a
dozen combinations — the contract is a committed text file that the test
regenerates and compares byte for byte. The file is the specification: any
change to it lands as a reviewable diff instead of a silent behavior shift, and
a combination nobody thought to write a case for is still covered.

Goldens ride the existing tracks rather than adding one. `test/golden/` runs
under `test:fast`; `test/render/golden/` runs under `test:render`.
`test/golden/golden-file.ts` is the shared, framework-free plumbing both use.

| Golden | Track | Locks |
| --- | --- | --- |
| `test/golden/sidebar-row-state.golden.txt` | fast | `buildSidebarRowView` over activity state × seen bit × worktree job × deletion phase × vendor, plus invariance under unrelated transcript timestamps, spinner frame sets, the `withSpinnerFrame` overlay contract, subagent marks, subtitle truncation, the PR chip, and `tabRowActivity`. |
| `test/render/golden/*.frame.txt` | render | Whole captured OpenTUI frames of the real `SidebarTree` — every state glyph, the per-level indent, the right-edge cluster, search pruning, view tabs, move mode, the recent-jump row, and the empty rail. |

Rules:

- **Regenerate deliberately, then read the diff.** `ROVE_UPDATE_GOLDEN=1 bun run
  test:fast` / `ROVE_UPDATE_GOLDEN=1 bun run test:render`. An unexplained line
  in that diff is the finding, not the noise.
- **A missing golden fails.** It is never auto-created on first run — a golden
  that writes itself would pass its own first CI run while asserting nothing.
- **Pin anything ambient the capture depends on.** The sidebar goldens pin the
  locale (subtitles come from `t()`) and every timestamp (the row view compares
  `at` against transcript mtime). A frame that animates masks exactly its
  animating cell and stays byte-exact everywhere else; a row whose label comes
  from real git HEAD is kept out of the frames and covered by the pure matrix.
- **A golden replaces the cases it subsumes.** Keeping a hand-written sample of
  a row the table already enumerates leaves two sources of truth that can
  disagree. What survives alongside a golden is what a table of outputs cannot
  state: a collapse across an axis (all six `TaskStatus` values must produce ONE
  runtime projection), agreement BETWEEN functions (`rowIsLoading` vs the view's
  own `loading`), and a keypress proving a CALLBACK fired — a binding that was
  never registered renders identically to one that works.

## Terminal input performance

With an isolated `visual:serve` fixture running, run `HEADED=1 TEST_URL=http://localhost:5273 node e2e/terminal-input-perf.ts /tmp/rpaint-run` from `packages/rove-harness`. It opens the fixture shell through the 1280×800 `/harness`, measures browser-input-to-buffer latency for idle typing and typing during real PTY output, and saves screenshots plus raw timing samples. The workload also checks Unicode output, backspace clearing, and returning from the alternate screen. Use a fresh output directory for each comparison. Headless Chromium's WebGL rendering can dominate latency; compare runs in the same browser mode and inspect the recorded incoming frame timestamps before attributing a delay to Rove.

Visible terminal snapshots use the renderer's frame callback and commit React updates before that frame draws. `test/render/terminal-frame-scheduler.test.tsx` pins this with one explicit render pass; waiting for several passes would hide an extra-frame regression. `test/tui/terminal-refresh-scheduler.test.ts` covers burst coalescing, cancellation, reattach, and synchronized-output retries. Non-visual consumers retain the timer fallback.

`bun scripts/terminal-paint-bench.ts` from `packages/rove` compares whole-content replacement with retained row buffers using the real OpenTUI renderer. This measures conversion and rendering cost, and supplements the browser journey rather than replacing it.

## Performance measurement

`bun run perf:measure` from `packages/rove-harness` measures the TUI's user paths on this machine. With `--baseline=<file>` it compares against that file; when the file does not exist yet, this run is written to it, so the first run of a series is its baseline. It starts a cold, isolated fixture on port base 5373, seeds two tasks that run a plain `bash` (no engine), and drives the real OpenTUI through the browser harness: 10 s idle, 10 task switches, 30 typed keys. It then appends `perf:golden --fast`. Exit 1 means a metric moved past its tolerance (counts: 10% or 1, whichever is larger; timings: 50% or 15 ms). `--update-baseline` rewrites the `--baseline` file with this run; `--out=<dir>` keeps the run's `report.md`, `metrics.json`, raw profiles and one screenshot per phase (default `.scratch/perf/<timestamp>`).

It is not a CI gate: wall-clock numbers depend on the machine, so a baseline only means something for machines of the same spec. The nightly cloud routine keeps its baseline, run history and failed attempts on the `perf-data` branch.

The counts come from two env-gated sinks, off by default (each hook is one boolean test when off):

- `ROVE_RENDER_PROFILE=<file>`: once a second, a JSON line per process with `t`, `pid` and counters: `commit.<pane>` (React commits of `root`, `sidebar`, `workspace`, `files`), `frame` (frames drawn), `key` (key events dispatched), `stateNotify` / `stateListener` (state-cell changes and the listeners they woke), and the terminal stages `feed`, `publish`, `paintRow`. `profileMark` lines record one-off moments, such as `firstFrame` in ms since process start.
- `ROVE_SPAWN_PROFILE=<file>`: one line per child process, with the call site.

Set either variable on any Rove process to record the same data by hand. Add a counter with `profileTick` from `src/lib/render-profile.ts`, or wrap a subtree in `RenderProfiler` (`src/tui-react/lib/render-profiler.tsx`).

## Behavioral self-test

`test/behavior/harness.ts` runs the published `dist/cli/rove.js` entry in a
disposable HOME and XDG tree with PATH-first
CLI and fake engine shims. Daemon and PTY Host paths derive from that home, so
setup and teardown cannot reach production state.

The suite currently pins:

- built CLI update behavior;
- `rove` identity and `ROVE_*` precedence through the public entry point;
- PureTUI terminal title publication when native PTY support is available;
- headless `rove api add --prompt` auto-starting `<taskId>::tab-1`;
- `send` reusing that exact hosted session;
- delete stopping the hosted session and removing the worktree (the branch
  survives).

Behavior tests run in CI and the release workflow. They require a build first:

```bash
cd packages/rove
bun run build
bun run test:behavior
```

These drive a real PTY, a real daemon, and real child processes, so they are
timing-exposed in a way unit tests are not — the failure mode is a keypress
landing before the surface that handles it is live. Two rules keep that from
reaching the release pipeline:

- **Retry is configured** (`--retry=2` on `test:behavior`), for this suite
  only. A single red run of a process-driving test is not evidence.
- **Poll, never sleep-then-assert.** A fixed wait encodes one runner's speed.
  Retry only presses that are safe to repeat. A key that changes state is sent
  once, before the loop: the open-worktree test presses `ctrl+q` once to reach
  the sidebar, then retries `o` until the editor shim records the open.
  Re-sending `ctrl+q` inside the loop would open the quit confirm once focus is
  already on the sidebar, and its modal would swallow every later `o`.

## OpenTUI visual ground truth

Agent visual iteration and UI acceptance have exactly one path:

```text
fixed 1280×800 Chromium → /harness → xterm.js → PTY sidecar
→ isolated dev:sandbox → real daemon/task/issue fixture → OpenTUI
```

```bash
bun run visual          # hermetic journey: real OpenTUI drives, assertions read the buffer (~10-15s)

bun run visual:serve    # warm iteration servers + reusable fixture (keep running)
bun run visual:dev      # fast baseline check against visual:serve (~2s)
cd packages/rove-harness && bun run visual:shot -- ctrl+a 1   # ad-hoc screenshot: Kanban (~2s)
cd packages/rove-harness && bun run visual:shot -- --out=shot.png
```

Iterate with the warm loop (`visual:serve` once, then `visual:dev` /
`visual:shot` per change — `visual:shot` takes key tokens plus `text:…` and
`wait:<ms>`, and prints the PNG path); accept with hermetic `visual`, which
refuses to reuse a running server — stop `visual:serve` first.
`ROVE_VISUAL_FRESH=1` forces a fixture rebuild.

`--scale=N` sets the device pixel ratio while the viewport stays 1280×800, so
the TUI should keep its cell grid and only the raster should get denser. At 2
the layout is currently wrong (see "Stills ship at 1×" below), so shoot at 1×.
Ports come from `ROVE_VISUAL_PORT_BASE`, so pointing the shot at another
harness instance (a throwaway home with a richer fixture, say) is just an env
var — the ground-truth path is unchanged.

### What the harness replaces, and therefore cannot prove

The sidecar resolves its launch command from `ROVE_PTY_DEV_COMMAND`. The visual
runners set that variable and `ROVE_PTY_DEV_CWD` to launch the isolated fixture.
`createSpecFetcher` returns the same spec for engine and shell modes and throws
when the command is unset. It does not fetch launch specs from the daemon.

The visual track proves browser input and rendering through xterm.js, the PTY
sidecar and the real OpenTUI process. It does not exercise production task-to-PTY
launch resolution. Changes to that path need the relevant CLI or hosted-session
tests in addition to any visual checks.

`packages/rove-harness/test/pty-spec.test.ts` checks command and cwd selection,
mode equivalence and the missing-command error. The session lifecycle tests
inject their own spec fetcher and cover spawn, attachment and teardown.

```bash
cd packages/rove-harness && bun run test
```

### `shift+<letter>` is pressed as the uppercase letter

`visual:shot`'s `shift+d` token presses `D`, not Shift-held-over-`d`. Through
Playwright → xterm.js the held modifier is dropped and the PTY receives a bare
`d`, so before this was fixed **every `shift+<letter>` chord measured through
the harness silently read as its unshifted twin** — `shift+g` (jump to bottom)
looked like a dead key, and `shift+d` looked like it was firing `d`'s action.
The probe that pins it: open the rename dialog and send `shift+q shift+w`. The
field must read `QW`; `qw` means the transport is eating Shift again.

A real terminal sends `0x44` for Shift+D and opentui's parser turns that back
into `{name:"d", shift:true}` (`s >= "A" && s <= "Z"` → `key.name =
s.toLowerCase(); key.shift = true`), which is exactly what pressing `D`
reproduces. Chords with a second modifier (`ctrl+shift+x`) are NOT covered by
this and remain unmeasurable here — legacy terminals send them as the same C0
byte as the unshifted chord anyway.

### README and docs assets

Marketing stills and the demo video ride that same `/harness` path, against a
RICHER throwaway home — the visual fixture is one empty task and photographs
as an empty product. `packages/rove-harness/e2e/hero-*.ts` owns it:

```bash
cd packages/rove-harness
bun e2e/hero-fixture.ts --fresh   # isolated home + a real repo with history
bun e2e/hero-seed.ts              # REAL Claude Code turns on two worktrees
bun e2e/hero-issues.ts            # the kanban board's stories (no quota)
bun e2e/hero-serve.ts             # warm capture stack on :5323 (keep running)

bun e2e/hero-stills.ts            # docs/assets/*.png (workspace, kanban, routines…)
bun e2e/hero-shot.ts --out=/tmp/probe.png ctrl+a l   # one ad-hoc frame
bun e2e/film.ts take kanban       # records e2e/films/kanban.cast.gz (no quota)
bun e2e/film.ts render kanban     # kanban.mp4 + kanban.gif from the cast — no stack needed
bun e2e/film.ts take routines     # routines.cast.gz (no quota; idempotent)
bun e2e/film.ts render            # every film that has a cast, 3× (routines) / 2× (mod demos)

bun e2e/hero-mods.ts           # link the five SDK examples (BEFORE serve)
bun e2e/film.ts take task-board   # also contrib-engine, settings-demo, hello-events, turn-notify
                                  # → docs/assets/mods/<name>.gif (render [name…] to re-encode)

# landing hero + README demo: three repos, Claude Code + Codex, close/reopen, the Inbox, a diff
HERO_ROOT=/tmp/rove-hero-multi bun e2e/film.ts setup multirepo   # its own 3-repo fixture (stops the old stack)
HERO_ROOT=/tmp/rove-hero-multi bun e2e/hero-serve.ts             # keep running
HERO_ROOT=/tmp/rove-hero-multi bun e2e/film.ts take multirepo    # REAL turns: quota
bun e2e/film.ts render multirepo                                 # clips for the composition
cd ../branding/films/multirepo && bun run render                 # hero-multirepo.mp4 + docs/assets/demo.gif
```

The README's demo is not that film: it is the landing page's own scripted demo window, recorded scene by scene
into `docs/assets/demo-landing.gif` by `bun e2e/landing-demo-gif.ts` (needs `ffmpeg`; no fixture, no engine).

The multi-repo take is raw: three real turns and first-run trust prompts.
The edit is a HyperFrames project, `packages/branding/films/multirepo`. Its
`cut.json` names each stretch of the take a scene shows, by cue (`ready-0`,
`{ "cue": "diff", "offset": 5.9 }`), and `render` writes those stretches as
clips plus `clips.json`; scene timing is generated from the clip durations,
so a re-take changes nothing by hand. Point `HERO_ROOT` at a neutral
directory — fixture paths are on camera. Out of Claude quota? Set
`HERO_ANTHROPIC_BASE_URL` + `HERO_ANTHROPIC_AUTH_TOKEN` at `setup` to route
the Claude tasks through an Anthropic-compatible proxy.

- **Engine colour is checked, twice.** `hero-env.ts` drops `NO_COLOR`, `CI`
  and `FORCE_COLOR` from the whole hero stack: a take driven from inside a
  Claude Code session inherits `CI=true`/`NO_COLOR=1`, and an engine that sees
  either draws in monochrome while Rove's own chrome stays coloured. A film's
  `colorProbes` then fail the take (parked in `.scratch/film/`, never over the
  committed cast) and every render unless enough pixels of the named colour
  show in the named cells — for `multirepo`, Claude Code's orange in the first
  session. The composition's `publish.mjs` repeats the check on the finished
  gif for Claude orange and the diff's green and red, so a palette that merges
  them fails too.
- **`renderScale` sharpens the render, not the layout.** The replay page draws
  the take's own cell grid at n× the font (`/harness?replay&scale=n`) on an
  n× viewport, so clips come out n× sharper with the layout the take filmed.
- **The take opens Files and never revisits a working tab.** The Files pane
  the diff beat clicks starts hidden; and a turn that ends while
  its tab is in view is consumed there, so it never reaches the Inbox the
  reopen films.

`hero-capture.ts` holds the input helpers every storyboard drives the TUI with
(typed-and-verified text, keys, clicks on on-screen text, waits), so a film
file is only its beats.

**Films** (`e2e/film.ts`, one definition per film in `e2e/films/`) split a
video into a TAKE and a RENDER. The take drives the live TUI like any other
capture, but records nothing but the PTY's output: `hero-serve.ts` runs the
sidecar with `ROVE_PTY_CAST=1`, the storyboard drops named cues, and the
recording lands as a committed asciicast (`<name>.cast.gz`), redacted and
verified clean (`film/redact.ts`). The render replays that cast into the same
`/harness` xterm (`?replay`) and screenshots one frame per output time, so
speed, cut points and encoding change by editing the film's `cut` — re-running
`render`, never the take. A 64s kanban take replayed at 1× matches a WebM of
the same take to encoder noise.

- **`HOME` stays the operator's** (as in `dev:sandbox`), alone among the
  isolation knobs: the engine under capture is the real `claude`, and a
  redirected home photographs a login screen. `ROVE_HOME_DIR` and the settings blob still land in
  `.scratch/hero/`, and every inherited daemon/task/`CLAUDE_CODE_*` marker is
  scrubbed — a capture run from inside a Rove task must never reach the
  operator's daemon, and an inherited child-session marker turns the engine's
  transcript off, which empties the pane the screenshot is of.
- **Turns are real, so the output is not reproducible** — expect the
  transcript, and so the framing, to differ every run. Seeding is idempotent:
  a re-shoot reuses the sessions it already paid quota for.
- **The kanban film is the exception: no engine, fully deterministic.** A
  card reaches In progress by being LINKED to a task or by its own `doing`
  status; the take is about the link, so `hero-issues.ts`
  seeds the board off the fixture's idle tasks, and `films/kanban.ts` fires a
  real `rove api issue-update --task` mid-take to move a card on camera. It
  files a story and creates a task, so it is NOT idempotent — re-take from
  `hero-fixture.ts --fresh && hero-issues.ts`. It also stops short of the
  drawer's Start: a story started into its own worktree boots the engine in a
  directory Claude Code has never seen, and the folder-trust prompt would be
  what got filmed.
- **The routines film costs no quota either, and IS idempotent.** A routine
  is a daemon record and the fixture seeds three, so `films/routines.ts` only
  needs the page; it composes one on camera and removes it through
  `rove api routine-delete` in its `afterTake`, leaving the same three rows the
  stills were framed on. It stops short of `run now` for the same folder-trust
  reason the kanban take stops short of Start.
- A plain `render` skips a film with no committed cast and prints one line
  for it.
- **Stills ship at 1×, and `--scale=2` is currently broken.** `--scale` should
  raise only raster density while the viewport — and so the terminal's cell
  grid — stays fixed. At 2 the TUI now comes back ONE column wide, with larger
  glyphs and the right pane cut off, though the same flag produced correct
  three-pane frames for the images it replaced. Something in the DPR path feeds
  the fit calculation, so a 2× still photographs a different layout rather than
  a sharper one. `hero-stills.ts` pins `STILL_SCALE = 1` until that is fixed;
  raise it back in the same change that fixes the regression.
- **The fixture repo carries its own CLAUDE.md, on purpose.** It lives under
  this repository's `.scratch/`, and project settings resolve upward — without
  one, the seeded engine picks up Rove's contributor rules and narrates them.
  One take photographed an engine apologising for a commit flag those rules
  forbid, in a transcript meant to show a toy client getting a timeout.
- **The harness owns renderer selection for every capture.** Opaque stills and
  recordings use WebGL. Transparent wallpaper captures use Canvas. Both can
  draw xterm's `customGlyphs`, so block-element and box-drawing characters in
  engine banner art and pane borders meet without gaps. The DOM renderer draws
  each cell from the font and leaves visible seams; use
  `/harness?renderer=dom` only to compare renderers while diagnosing a capture.
  If opaque WebGL cannot initialize or loses its context, `ChatTerminal` tries
  Canvas before it falls back to DOM. Transparent Canvas failures fall back to
  DOM rather than failing the take.
- **The mod films need their mods linked BEFORE the harness boots.** The
  TUI reads the mod registry once at start (`loadModEngines()`, and the
  pane/settings sections alongside it), so a mod linked mid-take contributes
  nothing the running TUI can see — `hero-mods.ts` runs before
  `hero-serve.ts`, and the storyboards only ever USE what is installed. They
  file real records (a story, a task), so each one's `afterTake` removes
  what it made; `resetTakeState()` (`films/mod-shared.ts`, run at the start
  of each take AND as `afterTake`) also clears what accumulates BETWEEN takes
  (a leaf pane, run logs, edited settings). A fresh
  `hero-fixture.ts --fresh && hero-mods.ts` is still the safest start.
- **Settings → Engines must never be filmed.** `HOME` stays the operator's, so
  that page renders their real engine accounts — e-mail address, login state,
  subscription. Selecting a section renders it immediately, so stepping DOWN
  the rail from General films Engines in passing; the mod films click the
  Mods row by its text instead (`openModsSection`), which crosses
  nothing personal and survives new rail entries. `hero-capture.ts` polls the
  buffer during `record` takes and aborts on an e-mail address, and a film's
  take refuses to save a cast that contains one, so this is enforced rather
  than remembered.
- **The hero home's socket is PINNED, not derived.** `.rove/` is the pre-rename
  runtime dir and every daemon bind drops a compatibility symlink there
  (`compat-link.ts`), which `runtimePath()` then PREFERS over the canonical
  `.rove/` path. One stray command exporting `*_HOME_DIR=<hero>` without the
  socket therefore leaves `<hero>/.rove/daemon.sock` pointing at the operator's
  real socket, and every later hero process silently attaches to their live
  daemon. `heroEnv()` stamps `*_DAEMON_SOCKET_PATH` explicitly, and
  `assertHeroIsolation()` throws when that link escapes the hero root — run
  every hero command through `heroEnv()`, never a hand-written env prefix.
- **The fixture seeds the skill hint by VERSION.** `HOME` stays the operator's,
  so an already-installed skill that is merely behind this build takes the
  *stale* path, gated on `skillHintSeen:v<N>` — unseeded, the TUI opens on an
  interactive "update now? [y/n/d]" prompt, never renders, and every capture
  times out waiting for the sidebar. `hero-fixture.ts` reads the version off
  the BUILT skill, so `bun run build` in `packages/rove` has to be current.
- **Video beats switch panes by CLICKING rows**, never by the `ctrl+a` prefix.
  The prefix is two strokes, and while an engine streams into the pane the
  second one gets starved — the storyboard then types its own navigation keys
  into a chat composer and films it.
- Encoding uses Remotion's bundled ffmpeg (`bun x remotion ffmpeg` from
  `packages/branding`); the repo has no system ffmpeg, and Playwright's build
  ships neither h264 nor the gif palette filters. That build is also
  `--disable-filters` with a small whitelist, so the speed-up is `-itsscale`
  and the gif frame rate is an output `-r` — `setpts` and `fps` do not exist.

Both commands rebuild a disposable fixture under `.scratch/opentui-visual-*`
(real git repo, real task, three issues via `rove api`). Each journey gets a
fresh `/harness` browser PTY and starts from the Workspace; the journeys are
independent, not one long stateful session. CI and release run this exact
command on Linux.

| Journey | Real OpenTUI route | Contract pinned |
| --- | --- | --- |
| Help and settings | Workspace → `F1` Help → close → Settings → close | Global modal and sidebar page transitions return to the live Workspace. |
| Worktree audit | Workspace sidebar → Worktrees → close | The daemon-backed Worktrees page loads from the real fixture and returns safely. |
| Story detail | Workspace sidebar → Kanban → select fixture card → detail drawer → close | Board selection reaches the persisted story detail without mutating it. |
| Story intake | Workspace sidebar → Kanban → New Story → title and description | The creation drawer accepts real terminal input and echoes it back. |

Ports derive from `ROVE_VISUAL_PORT_BASE` (default 5273): the base is Vite,
base+1 is the PTY sidecar. Two, not three — the daemon is reached over its
socket and has no port. A busy port fails fast — never reuse a stray server, and never point the fixture at a real HOME
or the shared `.dev-sandbox/home`. Local Terminal screenshots, native
`rove-harness` pages such as `/board`, render-test frames, and `dev:mock` cannot
approve visual changes; `test:e2e` (dev:mock) stays a PTY-transport smoke only.
Failure artifacts land in `packages/rove-harness/test-results/` (actual/diff/trace).

### Driving a live engine to observe STATE

The journey above proves what the TUI renders. A different class of bug —
"the badge never cleared after I answered" — needs a real vendor engine
running, answered by a real keypress, while the daemon's state is sampled
across the moment. The same harness carries it; the trap is that almost every
shortcut around it silently measures nothing.

What actually works:

- **Read and drive the TUI over the PTY sidecar.** With `/harness?run=<id>`
  open (tab `visual-<id>`), `GET /pty/screen?tab=visual-<id>` returns the
  visible rows as text plus `cols`, `rows` and `cursor`, and `POST /pty/keys`
  with `{"tab","data"}` writes raw bytes: `"\u0001h"` is `C-a` `h`, and
  `"\u001b[<0;3;20M\u001b[<0;3;20m"` clicks column 3, row 20. Send
  `Authorization: Bearer <home>/.rove/web-token`. The page must stay open,
  since closing it starts the detach grace that kills the tab.
- **Drive keys through the browser.** Chrome MCP over HTTP works even when a
  tool session has expired — `initialize`, keep the `mcp-session-id` header,
  then `tools/call`. Read the screen from `.xterm-rows`, and send keys by
  clicking `.xterm-screen` first, then targeting `.xterm-helper-textarea`.
  A page-level keypress does not reach the terminal.
- **Sample state from the daemon, not the screen.** `rove api inspect` reports
  both levels; a tab badge and its task rollup can disagree, and that
  disagreement is usually the bug.

What silently produces a false result:

- **A bare sidebar key right after boot.** Boot restores INTO the session
  (2026-08-09): any non-empty task store lands focus on the workspace pane, so
  `n`/`j`/Enter dispatch against disabled sidebar bindings and vanish without
  an error — the issue-#12 "keys are all dead" report; the injection path was
  never broken. Wait for the sidebar rows to hydrate (the focus flip rides the
  same commit), then normalize focus with the `C-a` `h` prefix before
  sidebar-scoped keys, and settle between strokes — the focus flip is a React
  state update, so a key sent in the same tick still hits the OLD gates.
- **`api read-output` for a vendor TUI.** Claude and Codex run on the alternate
  screen, so the text tail is escape-code noise (`">0q"`) no matter how healthy
  the session is. Absence of output is not absence of a dialog.
- **`api dispatch` as a stand-in for typing.** It publishes on
  `session.deliver`, which an attached client performs — with nobody attached
  the text goes nowhere and the call still answers `ok`. It also pastes text,
  which cannot select an option in a permission dialog. Check the reported
  `clients` count.
- **A non-TTY engine.** Claude exposes no AskUserQuestion tool unless stdin is
  a terminal; piped, it answers in prose and the dialog never exists.
- **Answering too fast.** The vendor notification that produces
  `permission_needed` fires only after ~6s of user idle
  (`DEFAULT_INTERACTION_THRESHOLD_MS`), so an instant reply reproduces a state
  the user never sees. Let the dialog sit.

Isolation for this mode is stricter than `ROVE_HOME_DIR` alone: the engine's
hook commands invoke whichever `rove`/`rove` is on PATH, which resolves its own
socket, so a sandbox daemon never sees the events. Inline the socket path and
the source CLI into the hook command itself. A fresh HOME also needs
`hasCompletedOnboarding` seeded and its folder-trust gate answered, and
`ROVE_PTY_DEV_COMMAND` must be a script path — nested quotes are lost when the
dev server re-spawns the sidecar.

## Scale: `rove-bench`

`bun run rove-bench` from `packages/rove` answers "what happens at 10,000 tasks". For each size (`--sizes`, default 100, 1,000, 10,000) it seeds a throwaway home, starts the real daemon on it, and times daemon start, `task.list`, changing one row, the web bridge's list build and push size, what a browser does with that push before React draws, and the CLI. `--branches` grows one repo's branch count and times the branch pickers. `--json <file>` saves a run; `--baseline <file>` prints each cell's change against one. It has no ceilings: it is a measuring tool, and its numbers are one machine's.

Reference run, 2026-11-09, Apple Silicon:

| | 100 | 1,000 | 10,000 |
|---|---|---|---|
| daemon start (ms) | 1084 | 866 | 858 |
| `task.list` p50 (ms) / payload (KB) | 1.4 / 44 | 1.9 / 445 | 64 / 4,482 |
| change one row: `task.pin` p50 (ms) | 1.2 | 3.3 | 28 |
| bridge list build p50 (ms) | 0.7 | 5.0 | 74 |
| bridge push to each browser (KB) | 58 | 584 | 5,888 |
| browser: parse the push + build rail rows (ms) | 0.2 | 0.8 | 8.3 |
| daemon memory (MB) | 122 | 155 | 341 |
| `rove api list` wall (ms) | 77 | 83 | 228 |
| list 100 / 1,000 / 10,000 branches (ms) | 17 | 32 | 193 |

Not measured: React drawing the rail (6,668 rows at 10,000 tasks), which needs a browser.

## Terminal endurance probe

`perf:golden` stays the fast release doctor. For multi-tab retention and
park/wake regressions, run the non-CI hosted-PTY soak on a development machine:

```bash
cd packages/rove
bun run pty:soak -- --tabs=50 --cycles=5 --lines=1200
```

It creates a disposable `ROVE_HOME_DIR`, drives long output through real hosted
shells, parks every tab, lets them keep emitting while hidden, then proves each
wake sees its exact delta. It fails on lost markers or any full-replay fallback,
not timing. `--tabs` accepts up to 100. The temporary home
(`$TMPDIR/rove-pty-soak-*`) is never deleted, so a failed run can still be
inspected, though only the success line prints its path; it never points at
production state.

## Regression policy

- A bug fix earns a test only if nothing else sees the defect (`AGENTS.md`
  Tests); that test fails for the reported defect and passes with the fix.
- Environment-shaped defects belong in `test/behavior/` when mocks would hide
  the real packaged path or process boundary.
- Protocol and lifecycle defects use real socket tests when practical.
- Pure state machines, parsers, launch builders, and key dispatch use fast
  deterministic tests.
- Performance gates assert operation counts, identity reuse, or bounded work;
  they do not assert wall-clock timing in CI.

## Architectural gates

- touched source files stay at or below roughly 500 lines;
- render paths do not run synchronous subprocesses outside the explicit
  whitelist;
- production code cannot import, spawn, or configure the retired session
  backend; the sole exception is `cli/legacy-tmux.ts`, which only diagnoses
  and removes pre-v0.8 leftovers for `doctor` / `reset`;
- published source changes include one patch changeset by default;
- daemon/orchestrator/engine edits are verified after replacing stale daemon
  processes in the chosen sandbox.

## Coverage

No CI job enforces a line-coverage floor: `render-track` dropped its 50%
per-touched-file floor and the `coverage-exemption:` lines it read. Line
coverage says a line ran, not that anything checked it; write tests by the
"pin behavior" rule in `AGENTS.md` instead.

### Editing the PR body re-runs the description gates

`pr-gates.yml` runs on `edited` and its file-size and UI gates read the PR's
current body through the API, so `gh pr edit <n> --body-file <file>` re-runs
them; no new commit is needed. The owner's PRs pass the same gates in
`bun run pre-pr -- --body-file <body>` instead.

## Required pre-PR command

```bash
bun run pre-pr -- --body-file <body>   # tiers and timing: docs/agents/dev-loop.md
```

Inspect `git status`, `git diff`, touched-file sizes, and the changeset before
committing. Do not weaken a gate to make a change pass; move logic to the
correct boundary or add the missing test seam.
