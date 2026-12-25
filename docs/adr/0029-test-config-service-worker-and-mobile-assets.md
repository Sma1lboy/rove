# ADR 0029 — Test config, the service worker and the mobile terminal assets

- Status: accepted
- Date: 2026-12-01

## Context

The last comments outside `packages/rove-mod-sdk` sat in five files that belong to no larger topic. These rules were comments there until ADR 0004 moved them here.

## Decision

### `packages/rove/vitest.config.ts`

1. `test/render/**` is always excluded from vitest. Those files use `bun:test` and mount real OpenTUI components, which vitest's node environment cannot run. They run with `bun run test:render`.
2. On Windows the files named in `test/windows-known-failing.txt` are excluded so the Windows job can gate on the rest. That list may only get shorter.
3. `resolve.alias` repeats the `paths` of `tsconfig.json`. vitest resolves imports through Vite, not through `tsc`, so without it `@/…` imports fail at run time.
4. `test/setup-env.ts` runs before every test file. It removes the ambient `ROVE_*` variables and points the home at an empty temp directory, so a result cannot depend on the developer's shell or saved presets.
5. Coverage counts `.ts` files only. OpenTUI components cannot execute under vitest at all, so counting `.tsx` measured the runtime, not the tests. `allowExternal` is on because these tests also run source from `rove-core`, `rove-client`, `rove-api` and `rove-daemon`.

### `packages/rove-web/public/sw.js` and `dictation-worklet.js`

6. The service worker does Web Push and carries the requests of proxied previews. Every push shows a notification, including one it cannot read, because browsers penalise a silent push. The notification uses the page's own tag, so the page's notice for the same event replaces it.
7. A notification click calls `page.focus()` and ignores its failure: focus needs the click's user activation, and without it the page still selects the task.
8. The dictation worklet is a file loaded by URL (`src/voice/dictation.ts`), not an inline blob: the bridge page's CSP allows `script-src 'self'` only. It posts one message per 2048 frames, enough for a level meter.

### `packages/rove-android/app/src/main/assets/terminal/terminal.js`

9. The host element resets its scroll position on every `scroll` event. When the keyboard shrinks the viewport, Chromium scrolls the hidden helper textarea into view by scrolling the host, and the refit does not undo it, which leaves the canvas above the top edge.
10. The first `fit()` waits for `document.fonts.load` of Maple Mono NF. Fitting earlier measures the fallback font's cell width.

### `packages/rove-ios/scripts/fixture-bridge.ts`

11. The fixture bridge serves `Sources/RoveMobile/Demo/demo-fixture.json`, the same file the app's in-app demo answers from (`Demo/DemoFixture.swift` resolves it the same way), on port 7896 with token `fixture`. Run it with `bun packages/rove-ios/scripts/fixture-bridge.ts` and point the tests at it with `TEST_RUNNER_ROVE_FIXTURE_URL=ws://127.0.0.1:7896/?token=fixture`.
12. It records every request; `GET /log` returns them oldest first and `DELETE /log` clears them. `KeyboardStateTests` reads `term.resize` and `term.input` from there.
13. Fixture keys: a missing op answers `{}`; `$by` picks a result by request args (`"taskId"` or `["taskId","tabId"]`, joined with `:`, `*` as fallback); `$same_as` answers like another op; `$ago_min` / `$in_min` are times relative to now (`"$as": "ms"` for epoch milliseconds); `$b64` is base64 of the given text.

### `packages/rove-web/public/preview-frame.js`

14. Safari sends a frame navigation to the service worker with an empty `clientId`, so the worker cannot look up which preview it came from. The referrer does not settle it either: the shim has removed `/__port/<grant>` from the page's address, and two previews can show the same path. The worker answers with a page that reads the `src` of the preview frame it sits in, which holds the grant, and goes to the same address under it. The bridge checks the grant as before.
15. That page loads Rove only where it sits in no preview: in a frame of another site, or in a frame Rove itself pointed at that address. Otherwise it shows an error. It also shows one when its script fails, when the service worker is not ready within 5 seconds, and after 3 reloads in 15 seconds, so a frame is never blank and never reloads forever. These messages are English only, like the port proxy's own: a service worker has no language files.
16. A new tab has no frame to read, so the shim puts the grant into the address when the link is pressed.
17. The worker leaves the frames in `FRAME_CSP` (`web-static.ts`) alone: the bridge's response headers are what isolates them, and an isolated page cannot read its frame. `preview-frame.test.ts` fails when a frame is added there and not here.
18. `sw.js` loads the file with `self.importScripts?.()` so a unit test can run `sw.js` without a worker.
