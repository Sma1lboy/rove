# ADR 0022c — Web screenshot regression and tour rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-harness/e2e/web-shots.ts` and `packages/rove-harness/e2e/tour/` photograph `rove-web` (and the Electron desktop shell) for regression diffs and PR review. These rules were comments in that code until ADR 0004 moved them here. Usage, flags, isolation and reporting live in [`docs/agents/dev-loop.md`](../agents/dev-loop.md) (§ Web screenshot regression and § Screenshot tour).

## Decision

### Web screenshot regression (`web-shots.ts`)

1. `SCENES` keys must match `PAGE_IDS` in `rove-web`'s `ui.ts`, and `workspace` stays last in `SCENES`. Once a task opens, its blinking terminal remains mounted behind later scenes and causes spurious diffs.
2. `web-shots.ts` waits 6000 ms for the once-per-home first-run toast to clear and blurs `document.activeElement` before capturing so an unfocused terminal draws a still, hollow cursor.
3. `NOISE_PIXELS` is 50 because rounded-corner antialiasing drifts up to ~20 pixels between two captures of the same build while a 1 px layout shift moves hundreds of pixels.

### Screenshot tour (`tour/drive.ts`, `tour/electron.ts`, `tour/manifest.ts`, `tour/report.ts`, `tour/seed.ts`, `tour/shoot.ts`, `tour/theme.ts`)

4. `trackWire` (`tour/drive.ts`) watches `{ id, op }` / `{ id, ok }` frames on the bridge WebSocket, and `quiet` ignores unanswered requests older than `LONG_POLL_MS` (5000 ms). Without that cutoff, long-polling subscriptions would block every shot indefinitely.
5. `drive.ts` matches `{placeholder}` i18n keys by prefix before `{`, prefers elements inside floating menus or dialogs (`floating`) over same-named elements underneath, waits for `quiet(page)` before typing (a terminal drops keys typed before attaching to its stream), uses CDP touch events on one session for `longPress`, and blurs the terminal in `settle` so a blinking cursor never prevents two consecutive captures from matching.
6. `MANIFEST` (`tour/manifest.ts`) places entries that mutate seeded state (such as `split-right`) last, and `tour/shoot.ts` walks `MANIFEST` entry-by-entry across viewports so mutations affect later entries identically on every viewport. `palette-search` waits for `.palette input` before typing so letters do not fire sidebar shortcuts.
7. `sh` (`tour/seed.ts`) refuses to run outside the throwaway home's `root` so a seeding script can never commit in the caller's checkout. `seedHome` writes a minimal `.zshrc` (`PROMPT='%# '`) so fallback shells omit user and host names, pins `GIT_ID` dates so commit hashes stay stable, uses a weekly routine (`0 3 * * SUN`) to avoid relative minute labels that drift between runs, and intentionally lets the Compare round's `add --count` fail startup against a bash engine so the two exited-shell tasks populate Compare and Inbox.
8. `standInClaude` (`tour/theme.ts`) installs a waiting script rather than bare `bash` because Rove identifies a tab's engine from its foreground process (`bash` would read as the helper engine). `projectDir` mirrors `encodeCwd` in `rove-core`'s Claude history reader (`cwd.replace(/[^a-zA-Z0-9]/g, "-")`).
9. `tour/electron.ts` kills every process returned by `descendants(proc.pid)` on teardown because the install window's installer outlives the Electron app. App shots pass `ROVE_DESKTOP_BIN: "/usr/bin/true"` (the shell checks for a `rove` binary before reading `ROVE_DESKTOP_URL` without running it), while install-window shots point `HOME` and `PATH` at an empty home so no `rove` is found.
10. `gridPage` (`tour/report.ts`) embeds each data URL once rather than twice so shared pages stay under `PAGE_BUDGET` (`3_700_000` bytes for the 4 MB share host). `diffPixels` decodes PNGs on a browser canvas so comparison needs no Node image library.

## Consequences

`web-shots.ts` copies `current` over `previous` without pruning removed scene files, so a scene removed from `SCENES` remains on disk in `.scratch/web-shots/` until cleared manually.
