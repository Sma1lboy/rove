# Working on rove-mygo

## How a change reaches the screen

React changes the small DOM (`src/dom`). `src/css` matches the style table, which the build makes from rove-web's Tailwind, and `src/box` turns styled elements into numbered nodes. A batch of operations goes to Go as JSON (`S.ops`), `app/core.go` applies it to MyGo elements, and MyGo lays out and paints. Input goes back as one JSON message, `{ "t": "down", "i": <node>, … }`.

## Never

- **Touch JavaScriptCore from a Go thread.** It lives on one pthread (`app/js_thread.m`). `js` and `jsCall` queue work for it.
- **Make the main thread wait for the page.** The page may wait for the main thread, when it asks for a size (`sync`). The other way round deadlocks.
- **Call `win.Update`.** Use `onWindow`. Work that runs after the window closed crashes the app, and its server is left running.
- **Change rove-web to suit this package.** A difference is fixed here. The two files replaced at build time are listed in `scripts/bundle-js.ts`.
- **Slow down typing, scrolling or opening a chat**, not even to save memory.
- **Use port 7890, `~/.rove`, the user's clipboard or their focus in a check.** `check/app.ts` starts apps that keep to themselves.

## Add a browser ability

One file per side, and one line in each list.

1. `src/capabilities/<name>.ts` exports `install()`. Add it to `src/capabilities/index.ts`.
2. `app/cap_<name>.go` holds a `capability`. Add it to `app/registry.go`. A name registered twice stops the app at start.
3. Compare with Chromium: add the steps to `check/input.ts`, which does them in both and expects the same result.

What a file can use:

| Need | Page | Go |
|---|---|---|
| Something happened in the window | `onHostEvent("name", …)` | `send(…)`; `sendWait(…)` when later keys and clicks must wait until the page handled it |
| The page wants something done | `host("name", text)` | `host: {"name": …}` |
| Change a drawn node | `S.ops.push(["op", el.bx.id, …])`, then `later()` | `ops: {"op": …}` |
| What the browser does unless prevented | `addDefaultAction("keydown", …)`; return `true` when done | |
| A new kind of element | `src/box/build.ts` | `kinds: {"kind": …}` |
| An element the app draws itself, chosen at run time | set `S.native = (el) => "kind:flags"`, or nothing for an ordinary element | `kinds: {"kind": …}` |
| After every frame, when a node goes, at start, at quit | | `frame`, `drop`, `start`, `quit` |

## Prepared places

| Ability | Files | What is there |
|---|---|---|
| Animation | `capabilities/animation.ts`, `cap_animation.go` | see "Motion" below. Transitions, `@keyframes` and `el.animate()` run in Go; repeated opacity loops run as system layers |
| Attachments, drag and drop | `capabilities/attachments.ts`, `cap_attachments.go` | empty; both are registered |
| Selecting and quoting text | `capabilities/selection.ts`, `cap_selection.go` | dragging, double clicks, the highlight, Copy and the quote button work. See "Text selection" below |
| Tab and the focus ring | `capabilities/focus.ts`, `cap_focus.go` | Tab and Shift+Tab move the focus in the page's order. The page decides where it is; Go draws `:focus`, `:focus-visible` and `:focus-within` on the node it is told (`markFocus`). `peer` focus styles are not drawn |
| Web pages: `<iframe>`, the browser panel | `capabilities/webview*.ts`, `cap_webview.go`, `webview_*` | see "Web pages" below |

## Web pages

A page is drawn by the system's web view (WKWebView), one for each frame or browser tab. MyGo keeps it *under* its own picture and paints a hole where it shows, so menus, dialogs and notices cover it, and layout, scrolling, clipping and corners apply to it as to any element.

- `S.native(el)` gives `web:<page>` for an element drawn by a web view. A frame is made when it is first drawn and ended when its element has left the document. WebKit is loaded by the first one.
- A frame is a real `<iframe>` inside a page of ours (`webview_shell.js`), so `sandbox`, its origin, `load` and `postMessage` are WebKit's own. That page only passes messages on. The app asks it for them (`__rove.next()`); a frame has nothing to call.
- Every page is `Untrusted` to MyGo. Frames share a store that is kept in memory and holds neither the app's cookies nor the bridge's token. Tabs have a store of their own, on disk in the packed app.
- A frame with no background shows the colour the app painted under it: `behind(el)` works it out, because the hole cuts that colour away.
- WebKit keeps every turn of the wheel. `webview_wheel.js` passes on the ones a frame has no use for.
- `roveDesktop.browser` is the interface Rove Desktop gives rove-web, without importing cookies. rove-web shows "Import logins" whenever that interface is there, so the buttons are shown but cannot import. `setBounds` and `setVisible` do nothing: the page is an element of the panel.
- A page out of view (scrolled out, `display: none`, another session) leaves the window, and WebKit slows it down: timers once a second, no animation frames.
- A tab never opens Rove's own address, by any name of this machine (`webview_address.go`). The machine's address on the local network is not one of them; a page there has neither the token nor the cookies.
- `new DOMParser()` returns a `SourceDocument`. As long as only styles, scripts, links, pictures and frames are asked for, the rest stays the text it was, so a page goes back as it came. The first question about anything else (`body`, `td`) parses it into a tree, which is what pasting needs. Elements found before that are not in the tree.

In a check, `web-check` says where each web view is and what process it has; the app's own picture shows a hole there. A web view's process is 0 until its page starts to load.

## Motion

- An element with a transition has `tn` in its node's style: `[properties, durations, easings, delays]`, four comma-separated lists of the same length, times in `ms`. A transition of nothing but variables is left out, because rove-web puts one on every element for its scrollbars.
- The style table keeps `@keyframes` as `keyframes[name]`, pairs of `[at, values]` with `at` from 0 to 1.
- `S.anim(el)` runs when an element is about to be restyled and `S.beforeSend()` before a batch is sent. Both run on every restyle or flush, so return at once when there is nothing to animate.
- `el.animate()` and `el.getAnimations()` ask `hooks.animate` and `hooks.getAnimations`.
- Styles follow the system's "reduce motion" setting (`__reduceMotion`). The page's own `matchMedia` still reports "reduce" until its motion is measured. `ROVE_MYGO_MOTION=less|full` replaces the system setting and `ROVE_MYGO_PAGE_MOTION=1` lets the page move. Checks run with `less`, except the idle check.

What does not move, or moves differently from a browser:

- Keyframes of background colour (`row-new`, `pane-flash`), grid rows (`row-in`, `row-out`, `fold-in`, `fold-out`), margin, filter and clip path.
- Large placeholders, the breathing of an icon that has children, the shimmer (still, in the gradient's first colour), `browser-load`, and a fade-in of an element whose own opacity is 0.
- Motion the page drives with `requestAnimationFrame` is off. AgentGlyph, decode-text, the character reveal and dither-wave were not measured.
- An element has one duration and easing for all its transitioning properties: those of the first one that can move. Easing per keyframe is ignored. Of endless animations only opacity moves.
- A measurement taken during a transition can be old when the transition was added in the same restyle as the value, or when only layout changed the size.

## Workers

`new Worker` runs rove-web's data, find and Mermaid scripts, each in its own JavaScriptCore machine on its own thread (`app/worker.m`), made when asked for. Messages are JSON with tags (`src/worker/clone.ts`).

- `terminate` stops a script that never returns with `JSContextGroupSetExecutionTimeLimit`, which JavaScriptCore exports but does not document. Without it such a script keeps its thread and a core until the app quits.
- KaTeX formulas are not laid out right: superscripts, fractions, roots and matrix cells are missing (`check/katex.ts`).

## Text selection

MyGo does the selecting: dragging, double and triple clicks, the highlight, Copy. A `user-select: text` region is one container (`n.selectable()`), and `user-select: none` inside it stays out.

- Go sends `selection` with both ends as `{id, at}`: a node and an offset in its text. `at` counts UTF-16 units, and an element standing in the line counts as one.
- `domPoint({id, at})` in `src/box/text-map.ts` gives the text node and its offset, `textPoint(node, offset)` goes the other way. They undo what drawing did to white space.
- `getSelection()` follows Go, and a change made by the page goes back to Go as `select`. `Range.getClientRects()` asks Go where the text is drawn, which makes the page wait for a layout.

Copy puts the texts alone on the clipboard at once, then the page writes what Chromium would, text and HTML (`selection-copy.ts`), after sending a `copy` event a handler may take over. `Selection.toString()` uses the same text rules.

When the page rewrites or removes a selected text, the ends move as in Chromium (`selection-edits.ts`): MyGo alone would keep a selection over appended words. A boundary on an element is drawn at the nearest text (`selection-point.ts`).

In MyGo these are `SelectionEnds`, `SelectTexts` and `TextRects` (`vendor/mygo/ui/textselect_points.go`).

## Editing

rove-web's own editors run here: ProseMirror for documents, CodeMirror for files. `capabilities/editing*.ts` does what a browser does in a `contenteditable` element, and `cap_editing.go` takes the text, the input method and the clipboard and paints the caret and the highlight.

- Go sends `edit-text`, `edit-compose` and `edit-paste`. The page changes the DOM as a browser would, and the editor reads it through its `MutationObserver`.
- An editable element's selection, caret, highlight and Copy are its own; the selection goes to no `Selectable` container.
- `editing-place.ts` finds the text at a point and the point of a text, `editing-move.ts` moves by letter, word, line and paragraph.
- `editing-style.ts` adds the rules CodeMirror writes into `<style>` when it starts. It reads only `<style>` elements in `<head>`.
- `new CSSStyleSheet()` exists but its rules are not applied. The document editor needs it to exist: only then does it keep paragraphs far from the screen out of the layout, which it does with inline styles. Without that, 300 KB of Markdown took seconds to lay out. Any other rule given to one is reported in the log.
- `bun run check editing` does the same steps in Chromium and here, `bun run check documents` saves and reopens on a real server, and `bun check/editing-big.ts` measures 10,000 lines of source and 300 KB of Markdown.

Spelling is not checked, and a real input method was not tried, only composition sent by a script.

### Limit: a long document is built whole

A document that is only read has a node for every paragraph, seen or not. Measured once, with 300 KB of Markdown: the app went from 310 to 703 MB. The page made about 52,000 nodes and Go about 22,500. Of the 393 MB, Go held 208 (155 in use, the rest garbage) and JavaScriptCore 177 (87 in use, the rest pages not given back). Laid out text was only about 16 MB of it.

What would help, and was put off: in a long scroller, make no Go nodes for blocks far from the screen and let one box of an estimated height stand for them. That should save about 150 MB in Go and most of the first layout. It belongs in `src/box`, and it has to keep the scroll bar's length, jumps to a paragraph, and a selection that reaches into blocks not built. rove-web gives no hint here: its reader does not set `content-visibility`. The document editor hides far paragraphs itself.

## Accessibility

Nothing is made until the system asks for something inside the window. Asking for its title, frame or children is not enough; `AXSections` and `AXFocusedUIElement` are, as they point inside. Then Go sends `access` and the page starts to watch the document. It stops, and both sides let go of everything, when nobody asked for 60 seconds and VoiceOver is off.

- `accessibility-name.ts` computes names and descriptions, `accessibility-tree.ts` roles, states and actions, `accessibility-live.ts` what is read out.
- The tree is kept up to date, not made anew: a change marks an element and those around it (`touch`), and only marked ones are read again. That runs in slices of 2.5 ms, waits until 80 ms after the last key or click, and only what differs is sent. What an element says about itself must therefore depend on itself, what is inside it, or an element it names by id. `__accessDrift()` lists where the kept tree differs from a new one.
- `app/cap_accessibility.go` holds the nodes and answers the system (`Context.OwnAccess`, `vendor/mygo/ui/access_own.go`). An element of the system is made when it is asked for, and so is its place on the screen. What is asked of an element comes back as `access-act`.
- A password is never told, not even in the name of what holds it.
- Live regions are read as `aria-live` says. rove-web marks no live region around the transcript, so new replies in it are read by finished sentences, at least 1.5 seconds apart while they stream. This goes beyond what Chromium does.
- `bun check/accessibility-cost.ts` measures typing and a streamed reply in a chat of 1500 messages, with nobody asking and with the tree kept.
- `bun run check accessibility` compares the tree the system gets with Chromium's on nine pages, operates controls through it and listens to a streamed reply. `check/accessibility.json` holds the known differences for each page, missing and extra. Lower a number when you fix one. Do not raise it to pass.
- The terminal is one text field without its contents.
A Go node is large too: about 2.1 KB for an empty box, 4.8 KB for a plain text and 9.7 KB for a text with a link in it (4,000 of each, measured once). Making them smaller was put off as well, because it pays only in long documents. Read from the code, not tried, it would save about 29 MB in the document above and less than 1 MB in a long chat, which has about 1,150 nodes. About 15 of the 29 MB would come from drawing a text of one style with `ui.Text` instead of `ui.Spans`; a streamed text that gains a second style then has to change over.

Shared files are `src/host`, `src/dom`, `src/css`, `src/box`, `app/core.go`, `app/boxes.go`, `app/nodes.go` and `app/registry.go`. When an ability cannot be done without changing one, say so and leave the change to the session that owns them.

## Check

`bun run check` builds, compares nine pages with Chromium element by element, types and pastes right after clicking another chat, uses the terminal, streams a reply, drops the connection, and starts the packed app in Chinese and English, and leaves a chat with looping dots alone for 20 seconds, expecting no frames (one is allowed for the sidebar's minute label). It fails after 10 minutes. Each run has its own directory under `/private/tmp/rmg-*`, its own server and its own ports, so several can run at once; it ends every process it started, and a later run clears what a killed one left.

Run only the parts you changed on your own Mac (`bun run check pages input`). The whole check runs on GitHub's macOS machines, one part after another, about 15 minutes, on every push to `native/react-mygo` and `native/mygo-*` (`.github/workflows/rove-mygo.yml`, job `check`); it finds new parts in `check/run.ts` by itself, and pictures and logs are in the run's `rove-mygo-check` artifact. What stays on a Mac of ours is time: `bun run latency`, and storage's budget for the script thread, which GitHub's run prints without judging.

`check/pages.json` holds, for each page, how many elements are known to have another size than in Chromium and how many are known to be missing. Lower a number when you fix one. Do not raise it to pass. An inline element without a box of its own counts as missing.

## Latency

Run `bun run latency` before and after a change, on a machine with a load below 6, and give both tables. Time starts when the app gets the input and ends when the frame was handed over. It leaves out what the system takes to deliver the input and to light the screen. Compare it only with other runs of the same command.

`ROVE_MYGO_MOTION=full bun run latency` measures with transitions and animations, as most users have them; without it they are off. The first line of the report says which.

macOS draws no frames for a window that is fully covered, and slows an app nobody can see. The test app reports itself as visible and asks not to be slowed, so a covered window measures like an open one. It stands beyond the lower right corner of the screen, on top, with a strip 3 points wide left showing: off every screen it gets no frames at all. The app users run does neither.

## MyGo

`vendor/mygo` is our fork, branch `rove`. Commit there, push it with `git -C vendor/mygo push origin HEAD:rove`, then commit the new pointer here. Pushing the pointer first breaks every other checkout.

## Working beside other sessions

- Do the points you were given and no more.
- One commit per point. Push your own branch once it builds.
- rove-web's source and what Chromium does decide what is right. Try it there when unsure.
- A point is done when it works from the interface, not when the code exists.
- What cannot be done goes on the list of limits. Do not work around it.
- Every wait has a limit. End your own processes by PID, never by name.
- Report what you did, how you checked it, the latency tables, and what you did not check.
