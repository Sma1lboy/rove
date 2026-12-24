# ADR 0023b — Desktop app shell and native browser rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-desktop/` wraps the `rove-web` client in an Electron shell driving the owner's installed `rove` CLI, plus a native `WebContentsView` side-panel browser exposed to `rove api web`. These rules were comments in that code until ADR 0004 moved them here. User setup, packaging, security posture, and logging live in [`docs/DESKTOP.md`](../DESKTOP.md).

## Decision

### Build, runtime install, and bridge lifecycle (`scripts/`, `src/shell/bridge.ts`, `src/main.ts`, `src/shell/setup.ts`, `src/shell/memory-log.ts`)

1. `packages/rove-desktop/scripts/setup-electron.mjs` runs Electron's own postinstall script because Bun skips it even under `trustedDependencies`; on CI it skips unless `ROVE_DESKTOP_ELECTRON=1` (set in `desktop.yml`) so a GitHub download hiccup cannot fail unrelated jobs. `packages/rove-desktop/scripts/build.ts` emits CommonJS bundles for main and preload with `electron` external for Electron's runtime.
2. `findRove` (`src/shell/bridge.ts`) checks a saved user path, `ROVE_DESKTOP_BIN`, process `PATH`, `KNOWN_DIRS`, `versionManagerDirs()`, and finally `fromLoginShell()` (`zsh -lc 'command -v rove'`) because a Finder-launched app starts with `/usr/bin:/bin` and cannot see Homebrew, Bun, or version-manager bins otherwise.
3. `launch` (`src/shell/bridge.ts`) runs `.cmd`/`.bat` shims through a quoted shell on Windows because Node refuses to exec batch files directly and spaces in the path would break unquoted commands. `start` prepends `dirname(opts.bin)` to `PATH` because `rove` starts with `#!/usr/bin/env node` and a Finder launch's `PATH` lacks the Node/Bun binary sitting beside `rove`.
4. `start` (`src/shell/bridge.ts`) retries only when stderr matches `/in use/i` (a race after `freePort()`); any other error aborts at once because it is the `rove` installation reporting a real failure. `redact` strips pairing tokens before any line is logged or shown.
5. Stopping a spawned bridge (`src/shell/bridge.ts`) kills the whole process tree on Windows (`taskkill /T`) and signals the bridge's own process group on POSIX, because `rove` from npm is a Node launcher and the real bridge is its Bun child. `start` hooks the app's `exit` event, so quitting during startup and `app.exit` (used by `relaunch`) stop it too. When the app is killed no code of its own runs: the bridge notices that its stdin closed and exits (`packages/rove-bridge/src/transport/stdin-lease.ts`). The app asks for that with `ROVE_WEB_STDIN_LEASE=<port>`; a bridge on any other port ignores it.
6. `main.ts` paints the window with `PAPER` (`#141413`) to prevent a white flash, sets a 5 s fallback timer to show the window even if the page never finishes loading, and uses `booting` plus `app.requestSingleInstanceLock()` so a Dock click during startup or a second launch cannot start a second bridge.
7. `lockDown` (`src/main.ts`) parses `requestingOrigin` as a URL before comparing against the bridge origin (Electron passes a full URL with trailing slash, not a bare origin) and ignores non-`defaultSession` contents so embedded `persist:rove-browser` views keep their own handlers.
8. On macOS and Windows, `main.ts` hides the title bar so native window controls float over the page's top strip, sets `document.documentElement.dataset.shell` (`mac-inset` / `mac-full` on macOS, `win-overlay` / `win-full` on Windows) on every load (dropping the inset in fullscreen); on macOS it also mirrors the page title's leading `(<n>)` inbox count to the Dock badge and keeps the app and bridge alive in the Dock on window close, whereas elsewhere closing the window quits because a windowless process is invisible.
9. `keepUp` (`src/main.ts`) restarts a crashed bridge on the same port (up to five attempts with backoff) so the open page reconnects without reloading; `relaunch` starts fresh after switching the `rove` binary; `savedBounds` discards saved coordinates whose display disappeared (undocked laptop or closed lid) and swallows write errors on a full disk.
10. `smokeTest` (`src/main.ts`) honours `ROVE_DESKTOP_SMOKE=<png>` (and optional `ROVE_DESKTOP_SMOKE_TASK=<n>`) to render the real window, save a capture, print page facts, and quit without depending on which OS desktop space is active.
11. `watchMemory` (`src/shell/memory-log.ts`) calls `bridgePid()` on every 1-minute sample because `keepUp` can restart the bridge with a new PID, flags any process over `WARN_MB` (2048 MB), and swallows log-write and `/proc`/stat errors so a full disk or a process exiting mid-sample never crashes the app.
12. `setup.ts` runs the no-`rove` installer window with no preload and no IPC: the page triggers actions by following `rove-setup:` links and receives output through `show()`; `plain` strips ANSI escapes and turns carriage-return redraws into newlines, and `ROVE_DESKTOP_INSTALL_CMD` swaps the installer for tests.

### Native side-panel browser and IPC (`src/browser-*.ts`, `src/preload.ts`)

13. `browser-protocol.ts` and `browser-snapshot.ts` import nothing from Electron so the main process, preload, and unit tests share wire types and snapshot logic without spawning Electron. `desktopBrowserSocketPath` (`browser-protocol.ts`) must stay identical to `defaultDesktopBrowserSocketPath` in `packages/rove-daemon/src/daemon/infra/paths.ts`.
14. `validateBrowserUrl` (`browser-protocol.ts`) permits only `http(s)` URLs and rejects Rove's own bridge origin so a browser tab can never load the bridge UI or its preload context.
15. `registerBrowserRendererIpc` (`browser-renderer-ipc.ts`) verifies `senderFrame.url` against the active bridge origin on every `ipcMain` channel so embedded `WebContentsView` pages can never invoke preload controls; `preload.ts` attaches only to the main Rove window.
16. `BrowserManager` (`browser-manager.ts`) gives background agent tabs a `1280×800` desktop viewport before panel attachment so layout and snapshots match desktop pages, re-adds the active view via `addChildView` so one tab sits on top per stage slot, and keeps `handoffTab` free of reloads so cookies and DOM survive human↔agent handoffs.
17. `startBrowserIpcServer` (`browser-ipc.ts`) speaks newline-delimited JSON (`{ id, method, params }` → `{ id, ok, result | error }`) over an owner-only Unix socket or Windows named pipe behind a narrow handler interface so socket protocol tests run without Electron.
18. `navigateContents` (`browser-automation.ts`) ignores main-frame `ERR_ABORTED` (`code === -3`) because normal client-side redirects emit `-3` before the real target loads.
19. `batchTab` (`browser-automation.ts`) clicks through DOM `scrollIntoView` + `click()` with `userGesture` because detached background tabs receive no OS hit-testing, and sets input values through the native prototype setter so React and Vue controlled inputs observe the change.
20. `fetchFromTab` (`browser-fetch.ts`) executes same-origin and relative URLs via `window.fetch` (`credentials: "include"`) in page context and cross-origin absolute URLs via `webContents.session.fetch` so persistent `persist:rove-browser` cookies still apply.
21. `buildSnapshot` (`browser-snapshot.ts`) skips Chromium's unnamed internal `generic` / `GenericContainer` node inside editable inputs (`insideEditable`), retains `LANDMARK_ROLES` in full snapshots for structure, and returns `null` when a `--root @eN` `rootBackendNodeId` is no longer in the live AX tree.

## Consequences

None beyond the documented limits in `docs/DESKTOP.md`.
