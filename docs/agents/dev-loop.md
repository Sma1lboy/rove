# Agent dev loop: mechanics behind AGENTS.md

Mechanics for running, previewing and shooting Rove while developing it.

## Scripts and dev flavours

Run scripts via `bun --filter @sma1lboy/rove <script>` or `cd packages/rove && bun <script>`.

- `dev` — real engines, **production** Rove state.
- `dev:sandbox` — real engines + your real `HOME`, throwaway Rove state under `packages/rove/.dev-sandbox/home`. Use this one. Its daemon, PTY host and engines keep running after the command exits. The sandbox daemon checks once a minute and ends all three itself when the checkout it runs from is gone, the task that started it (`ROVE_TASK_ID`) is deleted, or its lease expires. A sandbox under `.dev-sandbox/` or a temp directory that no `dev:sandbox` command has touched for 6 hours is stopped, engines included, by the next `dev:sandbox` command or by `dev:sandbox sweep`, which also deletes its `fixture-repo`; its other files stay. A running TUI or `--web` bridge counts as use. Stop yours right away with `reset`.
- `cd packages/rove-harness && bun run dev:sandbox` — the same `dev:sandbox` TUI in a browser, at `http://localhost:5173/harness` (xterm.js over the PTY sidecar). Reloading the page starts the TUI again from the current source; `?run=<name>` keeps one session across reloads instead. `-- --lan` also serves it to other devices and prints their address: anyone on the network who opens it gets a shell on this machine, so it is off unless asked for.

The retired npm package `@sma1lboy/kobe` is frozen at 0.9.64; `rove-docs/` is the public docs site (Fumadocs on Next.js, static export, content synced from `docs/`).

`bun run pre-pr -- --watch` (off by default) reruns the pre-pr checks 2 s after your last edit, one run at a time under `/tmp/rove-heavy.lock`, waiting while the 1-minute load is above 14. It only fills pre-pr's content-hash cache: a later `bun run pre-pr` takes a result only if it matches the current files, reruns anything that doesn't, and prints one `cache:` line saying which happened. It stops with the terminal that started it.

## Daemon boundaries

Mechanics: [`docs/design/daemon.md`](../design/daemon.md).

- Long-lived, refcounted on attached GUIs. Background consumers subscribe with `role: "pane"`; attached TUI clients hold GUI lifetime.
- Hosted engine PTYs belong to the separate PTY host and survive daemon restarts, EXCEPT sessions whose task left the index (a booting daemon sweeps those). The PTY host keeps its boot-time build until `rove reset`.
- Read `<ROVE_HOME>/.rove/daemon.log` first when debugging. After editing daemon/orchestrator/engine code, `rove daemon restart` — Bun doesn't hot-reload.

## Per-repo init

A repo can ship `.rove/init.sh` (runs before the engine, in the worktree) and `.rove/init-prompt.md` (the engine's first message). repo files win over the per-user state.json override. Mechanics: [`src/state/repos/repo-init.ts`](../../packages/rove-core/src/state/repos/repo-init.ts), user docs in [`CONFIGURATION.md`](../CONFIGURATION.md).

## Layout

opentui boxes are Yoga flexbox. Default to flex flow (`flexGrow`/`flexShrink`/`flexBasis`/`flexDirection`) — panes share width by ratio, not pixels. Hardcoded `width={N}`/`height={N}` only for a documented convention (the 12-cell sidebar rail), a terminal-grammar fixed glyph (a 2-cell `+`/`-` diff column), or a modal overlay. `width={N}` meaning "this big proportionally" is `flexGrow={N}`. Avoid `height="100%"`; use `flexGrow={1}`.

## Before opening a PR

Which suite runs where, and why some stay off PRs: [`test-gates.md`](./test-gates.md).

- **Local (`bun run pre-pr` fast tier):** every cheap package suite (rove-harness, rove-web and the channel packages among them), the architecture guards, and `scripts/pre-pr-rove-tests.mjs`, which runs `vitest related` over touched `@sma1lboy/rove` inputs (adding `ROVE_INCLUDE_SOCKET=1` with `--pool forks` when daemon paths change, mapping golden/fixture files to sibling tests, and falling back to full `test:fast` on test config or lockfile changes). Cached runs hit `pre-pr`'s content-hash cache.
- **Cloud (`.github/workflows/unit-gate.yml`):** the one check a PR needs; green merges. It runs on every PR to `main` that is not a draft, including the owner's. `package-tests` (lint and typecheck first) runs on all of them; the `@sma1lboy/rove` suites run when `scripts/pre-pr-rove-tests.mjs --github-output` finds their inputs changed. The `unit-gate` job always reports one stable check status so it can be set as a Required Status Check on `main` without stalling unrelated PRs.

`ci.yml` is a batch: it runs on `main` on a two-hour schedule (GitHub drops many ticks), before every release (`scripts/ci-run-for-sha.sh` dispatches it and waits), and on pull requests from anyone but the owner, along with `pr-gates.yml`. It is not run per PR, except by hand for one that changes stored files, upgrades, a protocol or how an engine starts. A red batch means one of the PRs merged since the last green one broke it; fix it or revert that PR at once.

The native app workflows (`ios.yml`, `android.yml`) skip the owner's PRs the same way, except a PR whose title starts with `[routine]`: the autopilot merges those on its own once every check passes, so they run the simulator and Gradle suites before landing. The prefix must be in the title when the PR opens; editing it in later starts nothing until the next push.

## Live web preview

The owner's machine only. The owner's live web is the test build: rove-web.sma1lboy.me → `127.0.0.1:7890`, a bridge that `~/srv/rove-web/run.sh` runs in a loop from `/Users/jacksonc/i/rove-local-test` (branch `web/preview`), serving its bundled `packages/rove-web/dist` (not vite dev, not the npm release). Any rove-web change goes there as soon as it works; merging can happen before, after or alongside. Installing there needs no approval. Elsewhere, check rove-web against a `dev:sandbox -- --web` bridge.

1. In `rove-local-test`: `before=$(git rev-parse HEAD)`, then `git fetch origin && git merge --no-edit origin/main` once the PR merged, or merge/cherry-pick the feature branch while it is still open. Never reset `web/preview`; it may carry unmerged work. Run the merge on its own and read its exit code before step 2: piped into `tail` or chained after a `;`, a failed merge still builds and restarts the old tree. A modified `bun.lock` that blocks the merge is install drift: `git checkout bun.lock`, then merge.
2. Changed `packages/rove-mod-sdk/src`? `bun run build` there first (other packages read its `dist/`). Then `bun run build` in `packages/rove-web`.
3. Restart the bridge only if the update changed code it runs: `git diff --quiet $before HEAD -- . ':!packages/rove-web' ':!docs' ':!.changeset' || kill $(lsof -tiTCP:7890 -sTCP:LISTEN)`. It reads `packages/rove-web/dist` from disk on every request, so a web-only change needs a page refresh, not a restart; every restart drops each open browser and phone into "reconnecting". Kill only that bun child, never the `run.sh` loop: it relaunches the bridge on the new code within 3s.
4. Changed daemon/orchestrator/engine code? `bun src/cli/rove.ts daemon restart --force` from that checkout's `packages/rove` (without `--force` a daemon from a newer install starts again on its own version), then check `ps -o command= -p $(cat ~/.rove/daemon.pid)` shows the checkout path (a release client can win the respawn).
5. Verify: the `assets/index-*.js` name in `curl -s https://rove-web.sma1lboy.me/` equals the one in the local `dist/assets/`. Then tell the owner to refresh.
6. `rove-local-test` is install-only. The commands that run there are the ones in steps 1 to 5: fetch, merge or cherry-pick, build, the bridge kill, the daemon restart. No edits, no commits of your own, no `git stash` (the stash list is shared by every worktree of this repo, so a `pop` there can apply another session's entry), no `reset`, no `checkout` of another branch, no dev server. Work in your own worktree and bring the branch over with step 1. Nothing lives only on `web/preview`. A commit picked there has an open PR, opened in the same turn, and that PR is merged or closed before the work is called done. `git diff --stat origin/main web/preview -- packages docs` must list only files of PRs still open: anything else is a change users never got.

## Web screenshot regression

`bun run build`, then `bun --filter rove-harness web:shots` shoots rove-web's pages (desktop 1440 and phone 390) on the isolated visual fixture and compares them with the last run's. It prints `{ dir, from, to, changed, added }`: `changed` lists the shots that differ by more than rounding noise, between commits `from` and `to`. The new shots are in `<dir>/current`, the ones they were compared with in `<dir>/previous`; `ROVE_WEB_SHOTS_DIR` moves `<dir>` (default `.scratch/web-shots`). A failed run leaves both as they were and writes `failed-<scene>-<viewport>.png`. It is not a `pre-pr` gate: a daily routine runs it against `main`. Known noise: the terminal prompt in `workspace-desktop` sometimes draws at another weight (about 300 pixels, over the 50-pixel noise threshold, so it can land in `changed`). Shots of a page that no longer exists stay in `current`.


## Terminal flicker on GPU loss

`bun run build`, then `bun --filter rove-harness web:gpu-flicker` opens rove-web on the visual fixture in headless Chromium with the real GPU, fills a terminal, leaves for Routines past the 500 ms that a parked terminal keeps its WebGL renderer and comes back, kills the browser's GPU process, and records every frame. It exits 1 when a frame's terminal differs from the steady one by more than 10% of its lit pixels (blank or white), apart from the time spent on Routines, and prints `{ dir, gpu, away, bad, log }`: `bad` lists those frames, `log` is the page's crash log, frames are in `dir` (default `.scratch/gpu-flicker`). `ROVE_GPU_FLICKER_CRASHES=2` kills it twice: Chromium then refuses WebGL, and the switch to the Canvas renderer still shows one blank frame. The page records `[webgl] context lost`, `renderer back` and `gave up, canvas renderer` in `localStorage["rove.crashLog"]`; Rove Desktop writes a `gone:` line to `desktop.log`.

## Away and back

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:away` replays what happens when someone leaves rove-web and comes back, on a throwaway home with a real daemon, PTY host and `rove --web` bridge (never `~/.rove` or the owner's 7890). Sessions run a stand-in Claude (`e2e/away/claude.mjs`) that writes each line typed into it to its chat file, so a send can be counted, and chats are files the run appends to, so "a reply came while away" is one line. The page reaches the bridge through a TCP hop (`e2e/away/proxy.ts`) that can leave its connection open but dead (sleep), reset it (a network change) or refuse new ones (offline). Desktop scenarios run in Chromium, which can freeze the page the way a background tab is frozen; phone scenarios run in WebKit at 390×844, where "hidden" is a dispatched `visibilitychange`, so a real iOS freeze or a page dropped from memory is only approximated (a reload). The `-relay` scenarios go through a local relay Worker (`wrangler dev`) that serves the relay page of this checkout. About four minutes for all of them.

- Each scenario prints `✓` or `✗` with the step that failed, its reason and a screenshot under `.scratch/web-away/<time>/`; the exit code is 1 when any failed. `--only <regex>` picks scenarios by id, `--keep` leaves the home, `--build` builds rove-web first.
- A scenario is a list of named steps in `e2e/away/scenarios.ts`. Add one when a "came back and it was wrong" report comes in: the report's steps, then what the person should see.
- Every scenario has a 150-second ceiling; past it the scenario counts as failed, its browser is closed, and the run goes on. Each browser opens a blank page before its first scenario; a browser that cannot (WebKit on this Mac has hung there at the system level, below Rove) fails its scenarios at once with that reason instead of hanging the run.
- The run never leaves processes or its home behind: on success, failure, a ceiling, or SIGINT/SIGTERM/SIGHUP it stops the bridge, the home's daemon and PTY host, and every process whose environment points into the home, waits until they are gone, then removes the home. A run killed with `-9` leaves its home, and the next run cleans it up (each home holds the pid of the run that owns it). Bots and engines in the home find the stand-in first on `PATH`, so nothing reaches a real model.
- `phone-terminal-background` (`e2e/away/term-paint.ts`) reads the terminal's pixels from a screenshot, not the DOM, and fails when the light theme's background is not what is on screen: cold start into a session, a session made a moment ago, back from the home screen, a dark and light theme switch, and three sessions in a row. It runs in Chromium with the iPhone user agent, so it takes the 2D background Safari gets; WebKit's GPU canvas going black on a real iPhone is not reproduced by any browser here.
- `--ci` runs only the scenarios marked `ci`: the ones that touch nothing outside the throwaway home. `desktop-rebuilt` moves the chunks in this checkout's `rove-web/dist` aside for a moment, and `desktop-daemon-restart` waits on a daemon restart, so both stay local. None is a `pre-pr` gate: the run needs a real daemon, two browsers and minutes of waiting on reconnects.

## Tables, JSON and notebooks

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:data-files` opens generated CSV, TSV, JSON, JSON Lines and `.ipynb` files from **Files** at 1440 and 390 px, on a throwaway home with a real `rove --web`. The samples (`e2e/data-files/samples.ts`, `notebook-samples.ts`) are normal, broken, GBK, very wide and very large. It checks sorting, filters, search, folding, the source view, and that a notebook's scripts reach neither the page nor a local server that counts requests; it prints how long the large files take. `--only notebooks` runs that part, `--engine webkit` uses WebKit. `--shots` takes only the review pictures, `--out <dir>` picks where pictures go. Not a `pre-pr` gate.

`bun --filter rove-harness e2e:mermaid` builds the gallery and the demo and draws diagrams in both ways, in a worker and on the page as through a relay: while a reply is written, after a theme change, broken, too large and hostile ones, in a chat and from a `.mmd` file. Add `webkit` to run WebKit too.

`bun --filter rove-harness e2e:media` builds the demo and plays a recording, a sound, a broken file and one from another site, on the desktop, on a phone and through a relay; add `webkit` to run WebKit too. The bridge's own range code serves the files, in 16 KB parts.

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:media-relay` starts this checkout's relay with `wrangler dev --local` and a real `rove --web` on a throwaway home, and plays a 30-minute sound and a video through it. `--old <checkout>`, built the same way, also pairs the old relay with the new bridge and the new relay with the old one, where **Load and play** must still work. `--engine webkit` runs WebKit.

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:previews` opens tables, JSON, notebooks, diagrams and recordings the way a person reaches them: from a session's reply, a bot's reply, a group message, **Files**, a project document, and a session over ssh. It runs in Chromium and WebKit at 1440 and 390 px on a throwaway home with a real `rove --web`; the ssh computer is a stand-in that runs the commands in another folder. The `diagrams` part writes a reply piece by piece in a bot, a group and its side thread, then enlarges the diagram, shows its source and changes the theme; a terminal session gets its reply whole, because its unfinished words come from the screen. It also opens a 1.6 GB sound and checks that the bridge stays small. Playwright's WebKit on Linux cannot seek in that file: it asks for it without a range, and Bun sends a streamed answer without its length. The walk only plays it from the start there. `--engine webkit` and `--only session|bot|files|docs|group|diagrams|ssh|heavy` run a part, `--out <dir>` picks where pictures go. Playwright's WebKit on Linux sometimes crashes in its own drawing threads; that part then runs once more, and the output says so. A phone here is an emulated one, not iOS Safari. Not a `pre-pr` gate.

`bun --filter rove-harness e2e:far-previews` opens the same files of a session on another computer that has Rove, from **Files** and from links in its chat. The two computers are one throwaway Linux: run `packages/rove-harness/e2e/far/setup.sh` there first (it uses sudo and changes the host name), then set `ROVE_WALK_BRIDGE` to the full path of `e2e/far/bridge.sh`. `ROVE_WALK_BROWSER=webkit` picks the browser, `files|files-phone|chat|chat-phone` runs a part, and `ROVE_DOCS_SHOTS=<dir>` saves pictures.

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:markdown-media` opens a Markdown file with a picture, a recording and a sound beside it, at 1440 and 390 px.

## Same place after a reload

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:browser-place` checks that the side panel comes back where it was after a reload: proxied local pages, files and the Files list. It uses a throwaway home, a real `rove --web` and its real local proxy, at 1600 and 390 px, once without a service worker and once without the Navigation API, as in Safari before 26.2. `ROVE_BROWSER_PLACE_ONLY=desktop|phone|desktop-nosw|desktop-nonav` runs one of the four; `ROVE_BROWSER_PLACE_SHOTS=<dir>` saves screenshots. Not a `pre-pr` gate, for the same reasons as `e2e:away`.

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:relay-ports` opens Rove through a local relay in Chromium and WebKit, at 1440 and 390 px, and checks that the panel shows its note in place of a `localhost` page. HTML files, notebooks, recordings and other sites still open. Not a `pre-pr` gate.

`bun --filter rove-harness e2e:relay-open` (after the same build; `ROVE_WALK_BROWSER=webkit` for WebKit) opens Rove over a local relay and checks how much the first and second open take, that a changed or wrong file is refused, and that the terminal lines up before and after its font arrives. Not a `pre-pr` gate.

`bun --filter rove-harness e2e:preview-origin` (same build) opens Rove at this computer's network address in Chromium and WebKit and checks that previews are isolated from each other. It also runs a real Vite server with hot reload and a cookie login, across a bridge restart. `e2e:preview-https` does the same behind https, with one host name and with `--preview-host`. `e2e:preview-relay` does it through a local relay Worker and a local `rove-preview` Worker. `e2e:preview-lan` opens pages at this computer's network address all four ways (`ROVE_LAN_ONLY="plain name,own domain,one name,relay"`, `ROVE_WALK_BROWSER=webkit`). `ROVE_PREVIEW_ONLY=chromium|webkit`, `ROVE_PREVIEW_SHOTS=<dir>`. None is a `pre-pr` gate.

`bun --filter rove-harness e2e:direct` (same build) opens Rove behind https with 40 ms of added delay and checks the direct connection: starting, dying mid-reply, coming back, the setting, a signed-out device, and long messages through a 1280-byte network. `ROVE_WALK_BROWSER=chromium|webkit|firefox` runs one, `ROVE_DIRECT_SHOTS=<dir>` saves screenshots. Not a `pre-pr` gate.

`bun --filter rove-harness e2e:preview-links` follows links and sends forms in two previews at once, through the real port proxy and service worker. It needs no build. In Chromium it runs a second time with the empty `clientId` Safari gives; `ROVE_WALK_BROWSER=webkit` runs it in WebKit. Not a `pre-pr` gate.

## Finding files and searching text

`bun run build` in `packages/rove-web`, then `bun --filter rove-harness e2e:files` searches a session's files, opens results at their line, opens files by name, line and absolute path, and searches a folder outside the session, at 1440 and 390 px. It uses a throwaway home and a real `rove --web`. `ROVE_FILES_SHOTS=<dir>` saves screenshots. Not a `pre-pr` gate, for the same reasons as `e2e:away`.

Measured on a checkout of 48,839 files (Apple silicon, load average about 15): the first listing takes 1.2 s; after that, ranking for one keystroke takes 14 to 27 ms at the median and 69 ms at most. A text search with 2 threads shows its first results after 0.38 s and ends after 6.7 s; one that finds nothing takes 1.9 to 7.8 s; a stopped search ends about 2 ms after the signal.

## Screenshot tour

`bun run tour` from the repo root shoots every page, dialog, menu and Settings section of rove-web, desktop (1440×900) and phone (390, touch), into `.scratch/tour/<time>/` with an `index.html` grid: about 130 shots in two and a half minutes. It builds rove-web itself.

- **What it shoots** is `MANIFEST` in `packages/rove-harness/e2e/tour/manifest.ts`: one entry per screen, with the clicks and keys that reach it. A new screen is one new entry. The run prints `manifest misses: …` when rove-web has a page (`PAGE_IDS` in `ui.ts`) or a Settings section (`SECTION_GROUPS`) no entry reaches. Steps name a control by its text, `aria-label` or `title`, an i18n key (`{ t: "rail.settings" }`) or CSS; a menu or dialog's entry wins over a same-named one under it. Give a control a `data-*` attribute when nothing else names it (`data-section` on Settings' sections, `data-field` on the New task chips).
- **Isolation.** Each run seeds three throwaway homes under the system temp dir (empty, signed-in-by-token, and a full one: two projects, five tasks with diffs (four bare `bash`, one on a custom engine that runs bash, so rows with and without an agent both show), inbox rows, routines, kanban cards and a Compare round), starts one `rove --web` per home, and at the end stops those bridges, the homes' daemons and PTY hosts, and deletes the homes (`--keep` leaves them). Tasks run `bash`, never an engine; no entry may click *New conversation*, *Start session* or *Retry*, which start one.
- **Steady shots.** Git dates and worktree names are pinned, the page's clock stands still 12 minutes after seeding and `Math.random` is seeded. A step waits for its target to show; a shot waits until every request the page sent its bridge is answered and the WebSocket has been quiet for 300 ms, then for two captures in a row to match. Two runs of one build differ only where seeded tasks tie on a timestamp (the inbox can swap the Compare round's two rows).
- `--viewports desktop|phone`, `--variants light,zh` (the entries marked `variants`, in light theme or Chinese), `--only <regex>` (entry ids), `--out <dir>`.
- `--theme <name|dir>` shoots a theme package instead of the manifest's other entries: one of `docs/examples/themes` by name, or any package directory. The full home also gets two Claude sessions with a conversation each (one finished, one mid-turn with a failed call and a call still open), the work those conversations describe in their worktrees, and the package installed and in use. `claude` is a script that waits there and the conversations are files, so no engine runs. Seven desktop scenes, and one phone shot that shows Rove's own phone UI, since a package draws nothing there (nothing selected; a finished, a running, a waiting and a failed session; the side panel on Diff; and `theme-live`, which reports a tool call and a subagent to a session while the page is open and waits for the tool's name to show) go to `.scratch/theme-<name>/<time>/`, about 35 seconds. A scene fails when the page logs an error, a slot of the package throws, or a box cuts text off without an ellipsis; its shot is kept. A step `{ report: { title, kind, tool? } }` sends that engine event to the seeded session with that title. The daemon drops a `running` claim that goes quiet, so a scene that needs a session mid-turn reports `turn-start` first. Engine quota is empty there: no account is signed in. With `--compare`, a package given by name is each checkout's own copy (the package before and after); one given by directory is that same directory on both sides, which shows whether the new package still draws on the old Rove.
- `--electron` runs the real desktop shell instead (desktop entries only, about three and a half minutes) and captures its window with the frame and traffic lights through `screencapture -l`, plus the three states of the install window. macOS only. The window opens without taking focus, so its traffic lights are grey, and its page clock runs.
- `--compare [ref]` (default `main`) checks the ref out to a temp worktree, runs `bun install` there, shoots both, and writes `compare.html` listing only the shots that changed (more than 50 pixels off by more than 24 per channel, not counting animated status dots), were added or went away. Both sides seed the same home path, so project paths on screen match. The manifest is always this checkout's; an entry the old build cannot reach fails on that side. Use it as a PR's UI evidence.
- `--share` publishes the grid (or the compare page) through `~/.local/bin/brand-studio-share` when that exists: JPEGs inlined, split into rounds of one series under the share host's 4 MB page limit. It prints the `/s/<slug>` link.

It does not replace `web:shots` (one shot per page, compared with the last run, run by a daily routine) or the TUI harness.

## Web performance benchmarks

- `bun run perf:web:fast` builds `rove-web` (pass `--no-build` to reuse `dist/`), measures bundle sizes and core/bridge micro-benchmarks, and writes JSON under `.scratch/web-perf/`.
- `bun run perf:web` runs the full suite including headless Chromium E2E on `demo.html?bots` and live HTTP `Server-Timing` checks against `rove-bridge`'s static handler.
- `bun run perf:web:scale` starts `rove --web` on a throwaway home with 75 live and 685 archived sessions and 12 MB chats, then measures first row, WebSocket bytes by op, session switch (time, CPU and components drawn), scrolling, components drawn per pointer move while the line between two blocks is dragged, redraws per status change and 30 s of idle, at 1440 and 390 px. Build `rove-web` first; `--runs=1` is a quick pass, `--out=<file>` keeps the JSON, and `--root=<checkout>` measures another checkout's build with this walk, for a before and after.
- Compare runs with `--out=<path>` and `--baseline=<path>` (prints `Before | After | Delta / Speedup` and flags >15% timing or >5% bundle regressions).
- In the browser console, call `window.__rovePerf.summary()` / `window.__rovePerf.entries()` to inspect live boot, session-switch, view, and RPC spans.
- Set `ROVE_PERF_TRACE=1` on `rove-bridge` to emit `[perf] <op> <source> <ms>ms` lines on stderr for `SwrCache`, `output.read`, and `term.attach` (off by default).

## Diagrams in `docs/`

Mermaid (` ```mermaid ` fences); ASCII only for ≤3 nodes with no states.
