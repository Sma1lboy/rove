import { EDGE_PX } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { createStore } from "../../store.ts"
import { appShell } from "../app-shell.ts"
import { isNarrow, narrowPane } from "../layout.ts"
import { narrowBack } from "../nav-history.ts"
import { topOverlay } from "./system-back.ts"

const SLOP_PX = 10
const SETTLE_MS = 200
const OWN = "input, textarea, select, [contenteditable]"
const PANEL = "[data-back-panel]"

export const backSwiping = createStore<"app" | "panel" | null>(null)

export const backPanel = (onBack: () => void) => (el: HTMLElement | null) => {
  if (!el) return
  el.dataset.backPanel = ""
  el.addEventListener("backswipe", onBack)
  return () => {
    delete el.dataset.backPanel
    el.removeEventListener("backswipe", onBack)
  }
}

function panelFor(target: Element): HTMLElement | null {
  const marked = target.closest<HTMLElement>(PANEL)
  if (marked) return marked
  if (target.closest("dialog") || topOverlay() || narrowPane.get() !== "workspace") return null
  return document.querySelector<HTMLElement>(".app > main")
}

export const startsBack = (dx: number, dy: number): boolean => dx > 0 && dx > Math.abs(dy)

export const completesBack = (dx: number, width: number, ms: number): boolean =>
  dx >= width / 3 || (dx >= 40 && ms < 250)

function scrollsSideways(from: Element): boolean {
  for (let el: Element | null = from; el; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

export function swipeBackToTasks(): void {
  let drag: { target: Element; panel: HTMLElement; x: number; y: number; at: number; dx: number; on: boolean } | null =
    null

  const settle = (panel: HTMLElement, dx: number, back: boolean) => {
    const done = () => {
      if (!back) panel.style.removeProperty("--back-x")
      else if (backSwiping.get() === "panel") panel.dispatchEvent(new Event("backswipe"))
      else narrowBack()
      backSwiping.set(null)
    }
    const to = back ? panel.offsetWidth : 0
    panel.style.setProperty("--back-x", `${to}px`)
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    panel
      .animate(
        { translate: [`${dx}px`, `${to}px`] },
        { duration: still ? 0 : SETTLE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      )
      .finished.then(done, done)
  }

  const release = (back: boolean) => {
    const last = drag
    drag = null
    if (!last) return
    last.target.removeEventListener("touchmove", move, true)
    last.target.removeEventListener("touchend", end)
    last.target.removeEventListener("touchcancel", end)
    if (last.on) settle(last.panel, last.dx, back)
  }
  const move = (event: Event) => {
    const e = event as TouchEvent
    if (!drag) return
    const dx = e.touches[0].clientX - drag.x
    if (!drag.on) {
      const dy = e.touches[0].clientY - drag.y
      if (Math.hypot(dx, dy) < SLOP_PX) return
      if (e.touches.length !== 1 || !startsBack(dx, dy) || !document.getSelection()?.isCollapsed) {
        release(false)
        return
      }
      drag.on = true
      backSwiping.set(drag.panel.matches(PANEL) ? "panel" : "app")
    }
    e.preventDefault()
    e.stopPropagation()
    drag.dx = Math.max(0, dx)
    drag.panel.style.setProperty("--back-x", `${drag.dx}px`)
  }
  const end = (e: Event) => {
    if (drag) release(e.type === "touchend" && completesBack(drag.dx, window.innerWidth, e.timeStamp - drag.at))
  }

  document.addEventListener(
    "touchstart",
    (e) => {
      const { target } = e
      release(false)
      if (backSwiping.get() || e.touches.length !== 1 || !isNarrow() || !(target instanceof Element)) return
      if (target.closest(OWN) || scrollsSideways(target)) return
      const edge = e.touches[0].clientX <= EDGE_PX
      if (edge ? !appShell() : target.closest("[data-swipes-right]")) return
      const panel = panelFor(target)
      if (!panel) return
      const { clientX: x, clientY: y } = e.touches[0]
      drag = { target, panel, x, y, at: e.timeStamp, dx: 0, on: false }
      target.addEventListener("touchmove", move, { capture: true, passive: false })
      target.addEventListener("touchend", end)
      target.addEventListener("touchcancel", end)
    },
    { passive: true },
  )
  document.addEventListener("touchmove", move, { capture: true, passive: false })
}
