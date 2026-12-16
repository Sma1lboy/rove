import type { Terminal } from "@xterm/xterm"
import { markScrolling } from "../../lib/scroll-reveal.ts"
import type { createTyping } from "../composer/term-typing.ts"
import { linesFromBottom, viewportAfterWrite } from "./term-scroll.ts"
import { attachWheelScroll, createSmoothScroll } from "./term-smooth.ts"
import { attachTouchScroll } from "./term-touch.ts"

type TypingState = ReturnType<typeof createTyping>

export interface XtermScrollController {
  resetSmooth(): void
  beginReplay(): void
  endReplay(): void
  reportScroll(): void
  userScroll(move: () => void): void
  dispose(): void
}

export function bindXtermScroll(
  term: Terminal,
  el: HTMLElement,
  textarea: HTMLTextAreaElement | undefined,
  typing: TypingState,
  onScrolled: (lines: number) => void,
): XtermScrollController {
  let heldBack: number | null = null
  let ignoreWipe = false
  let lastWipe = 0
  const smooth = createSmoothScroll(term, () => {
    heldBack = null
  })
  const detachWheel = attachWheelScroll(el, term, smooth)
  const detachTouch = attachTouchScroll(el, term, smooth)
  const onScrollbarDown = (e: MouseEvent) => {
    if (!(e.target instanceof Element && e.target.closest(".scrollbar"))) return
    heldBack = null
    smooth.reset()
  }
  el.addEventListener("mousedown", onScrollbarDown, { capture: true })
  const revealSlider = () => markScrolling(el)
  el.addEventListener("wheel", revealSlider, { capture: true, passive: true })
  el.addEventListener("touchmove", revealSlider, { capture: true, passive: true })
  const noteWipe = () => {
    if (!ignoreWipe && term.buffer.active.type === "normal") {
      const back = linesFromBottom(term.buffer.active)
      if (heldBack === null && back > 0) heldBack = back
      lastWipe = performance.now()
    }
    return false
  }
  const wipeScrollback = term.parser.registerCsiHandler({ final: "J" }, (params) =>
    params[0] === 3 ? noteWipe() : false,
  )
  const wipeAll = term.parser.registerEscHandler({ final: "c" }, noteWipe)
  const followInput = () => {
    heldBack = null
    smooth.reset()
    if (linesFromBottom(term.buffer.active) > 0) term.scrollToBottom()
  }
  const typed = typing.onKey(followInput)
  textarea?.addEventListener("paste", followInput)
  textarea?.addEventListener("compositionend", followInput)

  let lastScrolled = -1
  const reportScroll = () => {
    const next = linesFromBottom(term.buffer.active)
    if (next === lastScrolled) return
    lastScrolled = next
    onScrolled(next)
  }
  const scroll = term.onScroll(reportScroll)
  const written = term.onWriteParsed(() => {
    if (heldBack !== null && performance.now() - lastWipe > 1000) heldBack = null
    const target = viewportAfterWrite(heldBack, term.buffer.active)
    if (target !== null) term.scrollToLine(target)
    reportScroll()
  })

  return {
    resetSmooth: () => smooth.reset(),
    beginReplay: () => {
      heldBack = null
      ignoreWipe = true
    },
    endReplay: () => {
      ignoreWipe = false
    },
    reportScroll,
    userScroll: (move) => {
      heldBack = null
      smooth.reset()
      move()
    },
    dispose() {
      detachWheel()
      detachTouch()
      smooth.dispose()
      el.removeEventListener("mousedown", onScrollbarDown, { capture: true })
      el.removeEventListener("wheel", revealSlider, { capture: true })
      el.removeEventListener("touchmove", revealSlider, { capture: true })
      textarea?.removeEventListener("paste", followInput)
      textarea?.removeEventListener("compositionend", followInput)
      wipeScrollback.dispose()
      wipeAll.dispose()
      typed.dispose()
      scroll.dispose()
      written.dispose()
    },
  }
}
