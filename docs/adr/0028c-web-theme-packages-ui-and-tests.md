# ADR 0028c — Web theme packages, UI kit and test isolation rules

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-web/src/theme-package/`, `packages/rove-web/src/ui/`, `packages/rove-web/src/wall/`, `packages/rove-web/scripts/wall-film/`, and `packages/rove-web/test/` own theme package fault isolation and host controls, the shared Tailwind UI kit, the promo wall capture pipeline, and web test isolation. These rules were comments in that code until ADR 0004 moved them here. Styling and layout rules live in [`docs/DESIGN.md`](../DESIGN.md).

## Decision

### Theme packages (`theme-package/*`, `rail-phone.tsx`, `side-panel.tsx`)

1. `ensureThemeHostGlobal` (`theme-package/runtime.ts`) exposes one frozen `globalThis.__ROVE_THEME_HOST__` bridge so bundled pack components share the host's React instance rather than bundling a second copy that breaks hooks.
2. `ThemePackageBoundary` and `SlotErrorBoundary` (`theme-package/boundaries.tsx`) isolate crashes at two levels: a throw inside one slot falls back only that slot to its `fallback`, while a shell-level throw disables the active pack (`disableThemePackageAfterCrash`) so the built-in UI recovers instead of blanking the page.
3. `SlotExtrasProvider` (`theme-package/declarative.tsx`) and `useSlotExtras` (`theme-package/slot-extras.ts`) read each data kind only when a slot in the active manifest declares it, leaving every reader idle for plain themes and undeclared kinds.
4. `rail-phone.tsx` wraps `ThemeSlot` for `phone.row` inside `SwipeRow` so custom package rows keep phone swipe actions, and `SidePanel` (`side-panel.tsx`) keeps the right column mounted when a package provides `panel.frame` because the package's own tabs live there.

### UI kit contracts (`ui/*`, `wall/*`, `scripts/wall-film/*`)

5. `packages/rove-ui/src/button.tsx` performs no class merging (`tailwind-merge` is not used); callers passing `className` must not set position, color, or padding already set by the variant or hit target, because stylesheet order rather than prop order decides which utility wins.
6. `ui/shell/shell.ts` and `ui/status/tone.ts` write Tailwind class names as literal strings (`EDGE`, `TONE`) so Tailwind's scanner emits them, and keep DOM hook classes (`app`, `is-*`, `rail`, `workspace`, `split-leaf`, `is-active`, `term-host`, `prefix-guide`, `link`, `row-title`, `overlay`, `dialog`, `dialog-body`, `menu`, `toast`) that `tailwind.css`, `pane-focus.ts`, `focus-trap.ts`, `leave.ts`, `prefix.tsx`, and `row-tip.tsx` query directly.
7. `WORKSPACE` (`ui/shell/shell.ts`) sets `isolate` so terminal z-layers (such as a leaving terminal cover at `z-6`) stay beneath a peeking folded rail, and `TERM_HOST` keeps zero padding because `OverlayFitAddon` sizes the terminal grid from `.xterm`'s own padding rather than its host's.
8. `SIDE_BODY` (`ui/shell/panel.ts`) places columns and dividers by `grid-column` inside one grid so opening or closing one column never reparents another column's DOM node and reloads its iframe.
9. `LAYER` (`ui/review/link-badge.ts`) mirrors the textarea's box, wrapping, and touch display font size (16 px against iOS zoom) while `FIELD` clears UA padding, because any metric mismatch drifts the caret off the rendered link badges. `BAR` (`ui/chat/term-composer.tsx`) fixes its height to one line and grows upward (`ui/controls/grow.ts`) so typing never resizes or reflows the terminal above it.
10. `fit` (`ui/controls/grow.ts`) clears inline `height` when `!el.offsetParent` (hidden desktop bar) so stale heights never persist, hides `overflowY` below `--field-max` so scrollbars do not flash mid-transition, and checks `top` drift (`rises`) so bottom-pinned fields keep caret scroll while top-pinned fields stay scrolled to the top.
11. `Sheet` (`packages/rove-ui/src/sheet.tsx`) closes on backdrop click rather than `pointerdown` (closing on `pointerdown` lets the tap's `click` land on the page behind it) and stops `Escape` propagation so it closes only the sheet, not an underlying dialog.
12. `Select` (`ui/controls/select.tsx`) records `wasOpen` on press so clicking the trigger while its menu is open closes it instead of reopening it, and returns focus to the trigger button after a pointer pick.
13. `SwipeRow` (`packages/rove-ui/src/swipe-row.tsx`) ignores touches within `EDGE_PX` (24 px) of the left edge so the OS back-swipe wins, resets `start.x` once `SLOP_PX` (16 px) clears so the row does not jump by the slop, and promotes the moving row with `will-change-transform` because WebKit otherwise leaves background slivers over the revealed action.
14. `PhoneBarHost` (`ui/phone/phone.tsx`) renders the glass morph as two blobs overlapping by `LAP_PX` (14 px, the corner radius) under a `GOO_BLUR` (6) SVG filter with backdrop blur placed behind it during the melt only, because SVG filters cannot carry `backdrop-filter` and crisp glass returns at rest.
15. `StatusDots` (`ui/status/status-dots.tsx`) steps all active marks on one shared 80 ms clock that stops when every mark settles, reads `since` once per mount so later updates of the same look do not replay its entrance, and slows motion by `GENTLE` (3×) under `prefers-reduced-motion` instead of freezing.
16. `wall/icons.ts` reads engine brand marks through Vite so `tsc` does not walk the engine package, and `packages/rove-web/scripts/wall-film/clock-inject.js` freezes timers, `requestAnimationFrame`, and CSS animations until `__advance` steps the clock so `packages/rove-web/scripts/wall-film/film.ts` captures deterministic 60 fps frames.

### Web test isolation (`test/*`)

17. `test/act-on-click.test.ts` scans `packages/rove-web/src` (excluding `model.ts`) for raw `request(...)` calls to ops in `EDITED_OPS`, `tab.close`, and `tab.rename`, allowing a line only when the line or the line above it carries `act-ok:`. Optimistic edits must go through `AppModel` so clicks draw before the daemon round trip.
18. `test/i18n-namespaces.test.ts` guards against duplicate namespace keys across split catalog files because catalogs merge with a shallow `Object.assign`, where a duplicate silently drops the earlier file's keys and renders raw ids.
19. Tests that install `window`, `navigator`, or `localStorage` stubs (`test/lifecycle.test.ts`, `test/move-mode.test.ts`, `test/rail-cloud.test.ts`, `test/remote-task-menu.test.ts`, `test/panel-state.test.ts`, `test/term-notice.test.ts`) must restore prior globals and preserve real i18n catalogs (`realI18n`), because `bun test` shares one process and module mocks across files — a leftover location-less `window` breaks `auth.ts` and a mocked `t` breaks downstream assertions.
20. `test/relay-script-url.test.ts` imports `../src/relay-transport.ts?relay` with a query string to force a fresh module instance because `relay-transport.ts` reads `__roveRelay` once at module load.

## Consequences

`useActivity` (`theme-package/slot-extras.ts`) makes up to four requests per session (capped at `ACTIVITY_SESSIONS`) instead of one batched op, and `useGrow` (`ui/controls/grow.ts`) refits height on text changes only, leaving width changes (such as rotation) stale until the next keystroke.
