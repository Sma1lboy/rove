import { EDGE_PX } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { narrowView } from "../../panels/panel-layout.ts"
import { createStore } from "../../store.ts"
import { page } from "../../ui.ts"
import { appShell } from "../app-shell.ts"
import { isNarrow, narrowPane } from "../layout.ts"
import { backsToList, narrowBack } from "../nav-history.ts"
import { topOverlay } from "./system-back.ts"

const SLOP_PX = 10
const SETTLE_MS = 200
const LATE_MS = 150
const STILL_MS = 2_000
const TAP_MS = 700
const OWN = "input, textarea, select, [contenteditable]:not([contenteditable=false])"
const PANEL = "[data-back-panel]"

export const backSwiping = createStore<"app" | "covered" | "panel" | null>(null)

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

function slideTo(panel: HTMLElement, from: number, to: number): Animation {
  panel.style.setProperty("--back-x", `${to}px`)
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  return panel.animate(
    { translate: [`${from}px`, `${to}px`] },
    { duration: reduced ? 0 : SETTLE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
  )
}

interface Drag {
  readonly target: Element
  readonly panel: HTMLElement
  readonly x: number
  readonly y: number
  readonly at: number
  dx: number
  on: boolean
}

export function swipeBackToTasks(): void {
  let drag: Drag | null = null
  let landing: ((goes?: boolean) => boolean) | null = null
  let still: ReturnType<typeof setTimeout> | undefined

  const landLater = (panel: HTMLElement, back: boolean, from?: number) => {
    const run: { slide?: Animation } = {}
    const land = (goes = back): boolean => {
      if (landing !== land) return false
      landing = null
      clearTimeout(late)
      run.slide?.cancel()
      const own = backSwiping.get() === "panel"
      const clear = () => panel.style.removeProperty("--back-x")
      if (goes && own) setTimeout(clear)
      else clear()
      backSwiping.set(null)
      if (goes && own) panel.dispatchEvent(new Event("backswipe"))
      else if (goes) narrowBack()
      return goes
    }
    landing = land
    const late = setTimeout(() => land(), from === undefined ? TAP_MS : SETTLE_MS + LATE_MS)
    if (from === undefined) return
    run.slide = slideTo(panel, from, back ? panel.offsetWidth : 0)
    run.slide.finished.then(
      () => land(),
      () => land(),
    )
  }

  const letGo = () => {
    const last = drag
    drag = null
    clearTimeout(still)
    if (!last) return null
    last.target.removeEventListener("touchmove", move, true)
    last.target.removeEventListener("touchend", end)
    last.target.removeEventListener("touchcancel", end)
    return last.on ? last : null
  }
  const release = (back: boolean) => {
    const last = letGo()
    if (last) landLater(last.panel, back, last.dx)
  }
  const drop = () => {
    const last = letGo()
    if (last) landLater(last.panel, false)
    landing?.(false)
  }
  const tidy = () => {
    landing?.()
    drop()
  }
  const onNewTouch = (target: EventTarget | null) => {
    if (!(target instanceof Element && target.closest("button, a"))) return tidy()
    const last = letGo()
    if (last) landLater(last.panel, false)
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
      if (landing?.()) {
        letGo()
        return
      }
      drag.on = true
      backSwiping.set(drag.panel.matches(PANEL) ? "panel" : backsToList() ? "app" : "covered")
    }
    e.preventDefault()
    e.stopPropagation()
    drag.dx = Math.max(0, dx)
    drag.panel.style.setProperty("--back-x", `${drag.dx}px`)
    clearTimeout(still)
    still = setTimeout(() => {
      if (!drag) return
      drag.on = false
      landLater(drag.panel, false, drag.dx)
    }, STILL_MS)
  }
  const end = (e: Event) => {
    if (drag) release(e.type === "touchend" && completesBack(drag.dx, window.innerWidth, e.timeStamp - drag.at))
  }

  document.addEventListener(
    "touchstart",
    (e) => {
      const { target } = e
      if (e.touches.length !== 1) return release(false)
      onNewTouch(target)
      if (!isNarrow() || !(target instanceof Element)) return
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
  document.addEventListener("pointerdown", (e) => e.isPrimary && onNewTouch(e.target), true)
  document.addEventListener("click", drop, true)
  document.addEventListener("visibilitychange", tidy)
  window.addEventListener("pagehide", tidy)
  window.addEventListener("systemback", drop)
  for (const place of [narrowPane, narrowView, page]) place.subscribe(drop)
}
