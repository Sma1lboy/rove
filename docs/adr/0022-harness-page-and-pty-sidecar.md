# ADR 0022 — The `/harness` page and PTY sidecar

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-harness/` runs the `/harness` browser page, its Vite dev launcher (`dev.ts`, `vite.config.ts`) and its Node PTY sidecar (`pty-*.mjs`, `origin-policy.mjs`). These rules were comments in that code until ADR 0004 moved them here. Terminal lifetime, renderer selection and capture commands live in [`docs/HARNESS.md`](../HARNESS.md) and [`packages/rove-harness/README.md`](../../packages/rove-harness/README.md); visual fixtures, hero films and atlas rules are in [ADR 0022b](./0022b-visual-harness-and-film-pipeline.md); web screenshot tours are in [ADR 0022c](./0022c-web-screenshot-tours.md).

## Decision

### Dev launcher and Vite proxy (`dev.ts`, `vite.config.ts`)

1. `dev.ts` resolves `ROVE_HOME_DIR` to an absolute path and ensures the directory exists before spawning children. Relative paths would make the Vite server, the sidecar and the TUI disagree on the home directory whenever their working directories differ.
2. When `ROVE_PTY_DEV_COMMAND` is unset, `dev.ts` pins `ROVE_SANDBOX_HOME_DIR` to the session's home and blanks `ROVE_TASK_ID` and `ROVE_TAB_ID`. Launched from inside a Rove task, the inner TUI would otherwise treat itself as that task's own pane.
3. `dev.ts` mints the web token with `ensureWebToken(defaultWebTokenPath())` before spawning `pty-server.mjs` and passes it to Vite as `VITE_ROVE_WEB_TOKEN`. Nothing in `packages/rove-daemon` mints this file, so starting the sidecar without minting fails closed on every request.
4. `dev.ts` tears down the whole session whenever either `pty` or `vite` exits. Leaving the other half running strands an unusable page or an orphaned sidecar.
5. `vite.config.ts` sets `resolve.dedupe: ["react", "react-dom"]`. The monorepo holds two React versions (`rove-harness` pins `^19.2`, `branding` pins `19.0`), and a loose peer dependency would otherwise load two dispatchers and throw invalid hook calls in dev.
6. Under `ROVE_HARNESS_LAN=1` (`--lan`), `vite.config.ts` rewrites the proxied `/pty` `origin` header to `http://localhost`. The sidecar rejects non-loopback origins, so LAN clients would otherwise fail the upgrade.
7. `vite.config.ts` excludes `e2e/**` from Vitest. Without that exclusion, Vitest collects the Playwright specs and fails on their `test()` runner.

### Sidecar auth, environment and process safety (`origin-policy.mjs`, `pty-auth.mjs`, `pty-env.mjs`, `pty-parent-watch.mjs`, `pty-spec.mjs`)

8. `originAllowed` (`origin-policy.mjs`) admits requests with no `Origin` header because non-browser clients have no ambient browser credentials to forge. Every PTY HTTP route and WebSocket upgrade therefore checks both `originAllowed` (HTTP 403) and `ptyRequestAuthorized` (HTTP 401) through `ptyRouteDenial` or `verifyClient` in `pty-server.mjs`, because `originAllowed` alone admits both non-browser local callers and any other loopback page.
9. `pty-auth.mjs` reads the `0600` token file directly via `webTokenPath` instead of accepting it from the spawner. The sidecar is started from `dev.ts`, Playwright and manual runs, and a launcher that forgot to forward the secret would reopen the gate; path logic is duplicated in plain `.mjs` because `node-pty` runs under Node rather than Bun.
10. `expectedPtyToken` (`pty-auth.mjs`) reads lazily and caches only once non-empty. A one-shot startup read would wedge the gate shut for the whole process if the sidecar started before the token file was written.
11. `presentedPtyToken` (`pty-auth.mjs`) accepts `Authorization: Bearer` or `?token=` because WebSocket upgrades cannot set request headers. `ptyTokenAccepted` checks buffer lengths before calling `timingSafeEqual`, which throws on mismatched lengths.
12. `pty-server.mjs` binds `127.0.0.1` by default unless `ROVE_WEB_HOST` overrides it, because a PTY exposes arbitrary shell execution in the worktree. Its HTTP routes are `ws /pty`, `POST /pty/close`, `POST /pty/send` (spawns on send if the tab is absent so output buffers in scrollback), `GET /pty/screen` and `POST /pty/keys` (a headless xterm per session mirrors the output, so agents read the screen and press raw keys without a browser), plus `POST /pty/mark` and `GET /pty/cast` when `ROVE_PTY_CAST=1`.
13. `ptyEnv` (`pty-env.mjs`) strips `NO_COLOR` and sets `CLICOLOR=1` and `COLORTERM=truecolor`. CI and launcher shells often suppress color even though the child owns a real PTY.
14. `watchParent` (`pty-parent-watch.mjs`) checks both a changed `ppid` (POSIX reparenting) and `processAlive(parentPid)` (Windows keeps the old `ppid`), treats `EPERM` from `kill(pid, 0)` as alive, and calls `timer.unref?.()`. Without `unref`, the watchdog timer would keep the sidecar alive after shutdown.
15. `createSpecFetcher` (`pty-spec.mjs`) runs `ROVE_PTY_DEV_COMMAND` through `env.ROVE_PTY_DEV_SHELL ?? "/bin/sh"` and throws when the command is unset. Native Windows spawns have no `/bin/sh` (Git Bash's `sh` works), and returning `undefined` would turn into a late `TypeError` and a blank terminal.

### Sidecar session lifecycle, scrollback and recording (`pty-session-lifecycle.mjs`, `pty-scrollback.mjs`, `pty-cast.mjs`)

16. `createScrollback` (`pty-scrollback.mjs`) appends raw chunks with a running UTF-16 length total, shifts whole chunks off the head past `cap` (`SCROLLBACK_CAP` is 256 KiB in `pty-server.mjs`), always keeps at least the newest chunk, and flattens only on `replay()`. Re-flattening `(buf + data).slice(-cap)` per chunk would cost O(N·cap) during bursts and stall relay to the browser.
17. `createPtySessionManager` (`pty-session-lifecycle.mjs`) caps live sessions at `DEFAULT_MAX_SESSIONS` (64). Past the cap, `pickEvictableTab` evicts the oldest session with zero attached sockets, and throws when every session is actively viewed so ever-new `?tab=` ids cannot spawn `node-pty` processes without bound.
18. Backpressure (`DEFAULT_BACKPRESSURE`: 1 MiB high-water, 256 KiB low-water, 50 ms drain poll) pauses the PTY via `shouldPausePty` when any open socket crosses high-water and resumes via `shouldResumePty` only when every open socket drains under low-water; `applyBackpressure` is a no-op while already paused. One slow browser would otherwise grow `ws.bufferedAmount` without bound.
19. `spawnSession` arms the detach timer immediately so a spawn-on-send tab that nobody attaches to is still reaped. In `pty.onExit`, `clearDetachTimer` runs after closing sockets because a synchronous socket close handler re-arms the detach timer.
20. `attachSocket` returns early if `ws.readyState !== ws.OPEN` after awaiting `ensureSession`. A browser that left during spawn has already fired `close`, so adding it to `entry.sockets` would pin the session as watched forever.
21. On a re-attach with scrollback replay, `attachSocket` resizes the PTY to `(cols, Math.max(1, rows - 1))` before `(cols, rows)`. The ring holds recent bytes rather than a full screen, so going through another size forces full-screen diffing apps to repaint blank cells.
22. `schedulePaste` bracketed-pastes text (`\x1b[200~…\x1b[201~`) and sends `\r` after `enterMs` (150 ms). `ensureSession` pastes `spec.firstMessage` after `spawnedPasteMs` (2500 ms) only on a fresh spawn, never on re-attach, for paste-delivery engines whose first prompt cannot ride argv.
23. `casts` in `createPtySessionManager` stays keyed by `tabId` past process exit, and `createCast` (`pty-cast.mjs`) writes `RESET` (`\x1bc`) on `respawn` and drops duplicate `resize` sizes. A take that quits and reopens the TUI therefore stays one asciicast v2 file and `/pty/cast` can still read it after `/pty/close`.

### The `/harness` page and xterm setup (`src/routes/`, `src/components/`, `src/lib/`)

24. `RootComponent` (`src/routes/__root.tsx`) registers no global shortcuts, command palette or document-title badge. Any page-level handler would compete with keystrokes meant for the TUI inside xterm.
25. `PtyHarness` (`src/routes/harness.tsx`) treats an unnamed URL (no `?run=`) as a single-load session and sends `/pty/close` via `navigator.sendBeacon` on `pagehide` so abandoned reloads do not linger for the 10-minute detach grace. Unnamed live pages add 10 px inner padding (`framed = !namedRun && !replay`), while named runs and `?replay` keep the bare grid that baselines expect.
26. `PtyHarness` accepts `?wallpaper=` only when it starts with `/` (same-origin paths only) and injects `.xterm-viewport{background-color:transparent !important}` only when `wallpaper` or `hostbg` is set. Xterm paints `.xterm-viewport` opaque black even with `allowTransparency: true`, while opaque captures keep the cheaper default layer.
27. `openHarnessTerminal` (`src/lib/harness-terminal.ts`) is shared by `ChatTerminal` and `ReplayTerminal`, mirroring `CLAUDE_XTERM_THEME` (`claude.json`), loading `Unicode11Addon` (Unicode 6 measures emoji as 1 cell and breaks wrap/cursor alignment), suppressing `contextmenu` (so browser menus do not cover TUI context menus), setting `background` to `hostBackground ?? "rgba(0,0,0,0.01)"` when transparent (so OSC 11 reports a simulated host color or lets a wallpaper bleed through), and turning `cursorBlink` off in replay so frames never depend on wall clock. WebGL fills default-background cells solid black when transparent, which is why transparent captures select Canvas while opaque captures select WebGL.
28. `loadTerminalFont` (`src/lib/harness-terminal.ts`) warms every family in `TERMINAL_FONT_FAMILIES` via `Promise.allSettled` and then awaits `document.fonts.ready`. Bundled JetBrains Mono is Latin-only, so icon glyphs fall through to Nerd Fonts that would otherwise load after the first scripted screenshot (`▯▯`), and settling independently ensures a host without Nerd Fonts does not block.
29. `ChatTerminal` (`src/components/ChatTerminal.tsx`) reuses one module-level `PTY_DECODER` across stateless binary frames to avoid per-frame `TextDecoder` churn, and guards `ws.onmessage` on `disposed` because WebSocket close is async and writing to a disposed xterm throws.
30. `ReplayTerminal` (`src/components/ReplayTerminal.tsx`) waits two animation frames (`painted()`) after each seek write so Playwright screenshots the freshly painted frame. `planSeek` (`src/lib/cast.ts`) stays DOM-free for both replay and Node callers, applies only the delta on forward seeks, replays from the start on backward seeks (xterm cannot un-write), and coalesces adjacent output chunks into one write.
31. `ptyWsBase` (`src/lib/terminal.ts`) connects to `window.location.host` through Vite's `/pty` proxy instead of adding an offset to `window.location.port`, so only one place owns the port layout. `withWebTokenQuery` (`src/lib/web-token.ts`) appends `?token=` for the WebSocket upgrade; `webToken` reads lazily on first call and caches once so unit tests importing this module under Node without a DOM do not throw at import time, and `remembered`/`remember` catch `sessionStorage` errors in restricted browsers.

## Consequences

`src/lib/web-token.ts` still carries unreachable `<meta name="rove-web-token">` and `sessionStorage` fallback branches from before #855 removed the daemon-hosted web transport; `VITE_ROVE_WEB_TOKEN` is the only live channel until those branches and their synthetic-DOM tests are deliberately removed.
