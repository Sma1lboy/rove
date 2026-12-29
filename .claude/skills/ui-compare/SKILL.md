---
name: ui-compare
description: Show the owner a rove-web UI change as one shared page where the current UI and the changed UI both run on the same mock data, side by side, and a list on the left walks both to each change and rings the control that changed. Use when polishing rove-web UI (desktop or phone), when he asks for a before/after ("before 和 after", "对比一下", "让我点一点"), or before merging a UI change he has not seen. Not for the TUI, and not a replacement for testing on a real phone.
---

# UI compare

The owner judges a UI change by clicking it, not by reading about it. A board of screenshots got "我没看懂优化哪了"; a page where he clicks a line and both versions walk to that spot got a keep/drop answer per item in one message. So every rove-web UI change goes to him as that page.

## What the page is

- Two copies of the real rove-web, each packed into one HTML file. `before` is built from the base branch, `after` from your working tree. Both run on the demo's canned answers (`packages/rove-web/src/demo/`), so no daemon, no `~/.rove`, nothing to clean up.
- A third page puts the two in iframes. All three are published to the same share server, so the outer page can reach into both iframes: it clicks controls for him and draws a yellow ring with a one-line note.
- The left column has one button per change: a title, one sentence for before, one for after. Clicking it reloads both copies, walks them to that change and rings it. After that both copies are still live and he can keep clicking.
- Desktop shows one copy at a time with a 改之前 / 改之后 switch (two desktop layouts do not fit side by side above 560px each). Phone shows both at 390 wide.

## Steps

1. Make the change in your worktree. Give every control a step has to click or ring a `data-*` attribute if it has none; text selectors break on the first copy edit.
2. Check the mock data covers the screens you touch. An op with no entry in `packages/rove-web/src/demo/web-fixture.json` answers `{}`, and a component that maps over a missing array takes the whole page down. Add the entry. Everything under `src/demo/` is shared by both copies (`build.sh` leaves it out of the diff it reverses), and the fixture also feeds the phone apps' "try a demo", so keep additions realistic. If a change only shows on data in a certain state (an engine that is not signed in, an empty list), put that state in the fixture.
3. Write `steps.js` in a scratch folder (`packages/rove-harness/.scratch/<name>/`). Copy `example.steps.js` from this skill. Each step:
   - `id`, `title`, `modes` (`"desktop"`, `"phone"` or both), `before`, `after`. The two sentences say what he sees, in his words: "点 Add mod 落到一页空话", not "ModsView renders the empty state".
   - `go({ d, after, mode, live, ping, wait })` runs once per visible copy. `d` is that copy's `document`, `after` says which copy. Click with `el.click()`, mark with `ping(d, el, "一句话")`, pause with `await wait(ms)` so he can follow, and `if (!live()) return` after each pause (he may have clicked another step).
   - In the `before` copy the new control does not exist: ring the place where it is missing, or the dead end the old flow lands on, and say so.
   - Optional `NOTES`: a heading and lines shown under the list, for what you dropped or have not finished.
4. Build and publish, with `origin/main` fetched and your branch rebased on it:
   ```bash
   .claude/skills/ui-compare/build.sh packages/rove-harness/.scratch/<name>/steps.js "标题"
   ```
   It builds `after`, reverses your diff against `BASE` (default `origin/main`), builds `before`, puts the diff back, publishes with `publish.py` and prints the link. `SERIES=<slug> ROUND=<n>` publishes the compare page as that review round. Two vite builds, about two minutes; check `uptime` first. If it dies between the two builds it re-applies the diff on exit; run `git status` to confirm.
5. Run every step on the published link and open the screenshots:
   ```bash
   cd packages/rove-harness && bun e2e/ui-compare-check.ts <link> .scratch/<name>
   ```
   A step whose ring sits on the wrong element, or on nothing, is a broken selector in `steps.js`.
6. Send him the link with one line per step. Say what was not checked: touch, the soft keyboard and sheet drag gestures cannot be tested this way.
7. He answers per item. Revert the dropped ones in the same turn, rework the ones he criticised, and publish a new round with only what is still open. Open the PR when every remaining item is accepted.

## Loading states

`window.__roveDemo.load` in each copy controls how the mock answers: `set("live" | "slow" | "hold")` (at once, after 1.5 s, never; the few ops the shell needs always answer) and `forget()` (drop remembered replies and reload). The mode survives a reload, and once one is set the copy shows the same switch at the bottom of the page. A step that shows a loading look sets `hold`, reloads with `await fresh(d.defaultView.frameElement)`, walks to the screen, rings it, then sets `live` so he sees it land.

## Limits

- The share server caps a page at 4 MB and a packed copy is about 12 MB, so `publish.py` moves each copy's long base64 runs into part pages (identical ones shared by both copies) and publishes a small page that fetches them and writes itself out. A copy takes a few seconds to appear.
- The demo transport answers every op with canned data and remembers nothing except `prefs.set`. A flow that depends on the server changing state (install a mod and see it listed) shows the first screen only. Say so in `NOTES`.
- The terminal pane renders in the demo, but it replays a recording. Changes to terminal input are not something this page can show.
- `SHARE` overrides the publish command (default `~/.local/bin/brand-studio-share`). The pages must be served from one origin with no `X-Frame-Options`, or the walk-through cannot reach into the iframes.
