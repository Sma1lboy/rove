# Motion in rove-web

Read this before building or changing anything in rove-web that a person clicks, taps or watches change. It also covers the phone layout and the desktop and iOS shells, which draw the same pages. The TUI is not covered: a terminal redraws cells, and there motion stays on status glyphs.

## Why

A screen that changes in one frame leaves the person to work out what happened. They pressed something, their eyes were on the button, and the change landed somewhere else. Without motion they compare the old picture with the new one from memory. Motion does that work for them. Each piece of motion answers one of four questions:

1. **Did my press register?** The control answers within about 100 ms, under the finger: it sinks, changes colour, or its thumb starts to move. Without it people press twice.
2. **Where did this come from, and where did it go?** A menu grows out of the chip that opened it. A sheet rises from the edge it will be dragged back to. Closing runs the same path backwards, so the person learns where to find it again. A thing that vanishes with no exit reads as a glitch.
3. **What changed, and what stayed?** When rows open, the rows below slide down, so the eye keeps its place. When a value changes, the bar travels from the old length to the new one, and the distance it travels is the size of the change. When text is replaced, it blurs or fades in, so the eye lands on what is new and nothing else.
4. **Is it still working?** Anything that takes longer than about a second shows that it is alive: a pulse, dots, a shimmer.

Every way the screen can move between its states raises one of the four questions or none. A move that raises none of them needs no motion. A move that raises one and has no motion is a bug, the same as a missing hover state. The owner asked for missing motion more than a dozen times between 2026-11-10 and 2026-12-07 ("展开还是没动画啊?", "usage 点开后 unfocus 没有动画", "按这些按钮的时候都需要有动画效果呀"); each time the screen had shipped static and motion came in a second PR.

## What it looks like

- **It starts where the cause is.** The origin of the motion is the control that was pressed or the edge the thing lives on, not the centre of the screen.
- **It is short.** 100 to 200 ms for a control or a fold, up to 300 ms for a sheet or a bar that travels far. The person is waiting to do the next thing. Leaving is faster than arriving.
- **It slows into place.** Use `ease-snap` or an ease-out curve for things that arrive, ease-in for things that leave. Linear motion reads as mechanical, and a bounce reads as a toy. One exception, asked for by the owner on 2026-12-21: the phone tab bar's five icons each play one action of about 460 ms when tapped, longer than the limit above and with a little overshoot (`packages/rove-web/src/ui/phone/tab-motion.ts`). It stops at those icons.
- **It can be interrupted.** Use CSS transitions between states for anything that can be toggled quickly, so a second press turns it round from where it is. Keyframe animations are for things that arrive once.
- **Only what changed moves.** A switch moves its thumb. It does not also fade the page.
- **It names its properties.** `transition-all` is refused by the web UI gate. Animate `opacity`, `transform`, `scale`, `translate`, `filter`, colours, and `grid-template-rows` for height.
- **It has a still version.** Every transition and animation carries `motion-reduce:transition-none` or `motion-reduce:animate-none`. The state still changes, at once. When the motion is the only sign the press landed (the phone tab bar's pill), the still version fades in where it lands instead (`motion-reduce:animate-fade-in`).
- **It sets off before the heavy work.** A transition starts its clock when its style changes. If that change lands in the same commit as a page switch, drawing the page eats the first part of the slide, and on an iPhone it eats all of it. Change the moving piece first and switch the page after that frame is painted (`PhoneTabBar` waits two `requestAnimationFrame`s). Motion that must keep running through the switch moves whole HTML layers by `transform` and `opacity`: iOS Safari draws those off the main thread, but redraws a shape inside an SVG on it.

## What to use

The pieces in `packages/rove-web/src/ui` carry their motion. Build with them and the motion comes along. If a control you need does not move, add the motion to the shared piece, so every screen that uses it gets it.

| The change | Use |
| --- | --- |
| Press, hover, selected | `Button`, `Tabs`, `Select`, icon buttons: colour and press are eased already (`EASE_COLORS` in `packages/rove-ui/src/motion.tsx` for a new control) |
| Two or three choices, one picked | `Segmented`: the thumb slides |
| On / off | `Switch` |
| A thumb that will slide, while it is held | `PRESS` in `packages/rove-ui/src/motion.tsx` marks the control with `data-press`; `Switch` and `Segmented` stretch the thumb 4 to 6 px toward its destination. Not `:active`: on touch Chromium sets it only when the tap ends |
| A small group of rows the person just opened | `rowsIn` in `packages/rove-ui/src/motion.tsx`: 30 ms apart, the fifth row and later together. It moves what is inside each row, so the row can be pressed from the first frame. `Menu`, `MenuSheet`, `PickSheet` and `OptionList` carry it. Never for the session list, chat, search results, or rows that are drawn again |
| Closed while still opening | `turnRound` in `packages/rove-ui/src/motion.tsx`: the exit starts from the pose on screen |
| Dragged by a pointer or finger | The thing follows with no transition while held (`data-lifted:transition-none`), and settles only after it is let go |
| Rows open and close | `Fold` in `packages/rove-ui/src/motion.tsx`, with `Chevron` for the arrow. Not `{open && <X />}`, which has no way out |
| A box opens in place under the control that was pressed, and is unmounted when closed | `Arrive plain` in `packages/rove-ui/src/motion.tsx`: it grows on mount and leaves a copy that shrinks back, taking the parent's row gap with it. `ConfirmInline` carries it. `Fold` would keep a gap in a flex column while closed |
| Text or an icon is replaced by another | `Swap` in `packages/rove-ui/src/motion.tsx` |
| A value changes | `usageBar`: the fill travels |
| Menu, popover, sheet, dialog | `--animate-pop-in` / `--animate-pop-out`, `--animate-sheet-in` / `--animate-sheet-out`, `--animate-rise-in` / `--animate-sink-out` in `tailwind.css`; `leave.ts` plays the exit on a copy after React has removed the node |
| A new item arrives in a list | `--animate-rise-in` or `--animate-fade-in` |
| Data from the bridge arrives, or is shown before the bridge confirms it | `Stale` / `staleClass` and `Pending` in `ui/controls/stale.tsx`: the three looks in `packages/rove-web/src/AGENTS.md` § Loading |
| Waiting | `<Dots />` and `Button busy` (see `packages/rove-web/src/AGENTS.md` § A click shows before the server answers); `--animate-mark-pulse`, `--animate-dot`, `--animate-shimmer` |

`<details>` in chat and the Context panel still fold with their own CSS; they move onto one shared fold after PR #3000, which rewrites those rows.

## Checking it

A screenshot cannot show motion. Before the PR, press every control the change added or touched, in a real browser, and watch each one. To prove it, sample the animated property on every frame after the click and check it passes through values between the start and the end:

```js
const seen = []
button.click()
const t0 = performance.now()
while (performance.now() - t0 < 400) {
  await new Promise((r) => requestAnimationFrame(r))
  seen.push(Math.round(target.getBoundingClientRect().height))
}
new Set(seen).size
```

One or two distinct values means it jumped. Check the closing direction too, and a phone width.
