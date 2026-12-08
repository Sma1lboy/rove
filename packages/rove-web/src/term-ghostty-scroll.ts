import type { TerminalBufferState } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import {
  type CoastState,
  appWheel,
  coastStep,
  isWheelNotch,
  takeWholeLines,
  wheelDelta,
  wheelOwner,
} from "./term-scroll.ts"

const FALLBACK_ROW_PX = 15
const NOTCH_ROWS = 3
const TAP_SLOP_PX = 6

export interface GhosttyScrollHandle {
  reset(): void
  dispose(): void
}

export function attachGhosttyScroll(
  el: HTMLElement,
  gterm: GhosttyTerminal,
  getState: () => TerminalBufferState | null,
  sendInput: (data: string) => void,
): GhosttyScrollHandle {
  let coast: CoastState | null = null
  let appCarry = 0
  let smoothActive = false

  const rowPx = () => {
    const rows = gterm.geometry.rows
    const h = gterm.element.clientHeight
    return rows > 0 && h > 0 ? h / rows : FALLBACK_ROW_PX
  }

  const reset = () => {
    coast = null
    appCarry = 0
    if (smoothActive) {
      smoothActive = false
      gterm.resetSmoothScroll()
    }
  }

  const forwardAppWheel = (lines: number, clientX: number, clientY: number) => {
    const { cols, rows } = gterm.geometry
    const clamped = Math.max(-rows, Math.min(rows, lines))
    if (clamped === 0) return
    const box = gterm.element.getBoundingClientRect()
    const col = box.width > 0 && cols > 0 ? Math.floor(((clientX - box.left) / box.width) * cols) + 1 : 1
    const row = box.height > 0 && rows > 0 ? Math.floor(((clientY - box.top) / box.height) * rows) + 1 : 1
    const modes = getState()?.modes
    const mouseTracking = (modes?.mouseTrackingMode ?? "none") !== "none"
    const applicationCursorKeys = modes?.applicationCursorKeysMode ?? false
    sendInput(appWheel({ mouseTracking, applicationCursorKeys }, clamped, col, row))
  }

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const state = getState()
    const alternateScreen = state?.screen === "alternate"
    const mouseTracking = (state?.modes?.mouseTrackingMode ?? "none") !== "none"
    e.preventDefault()
    e.stopImmediatePropagation()
    const cellHeight = rowPx()
    const rows = gterm.geometry.rows
    const delta = wheelDelta(e, cellHeight, rows)
    if (wheelOwner({ alternateScreen, mouseTracking, shift: e.shiftKey }) === "app") {
      if (smoothActive) {
        smoothActive = false
        gterm.resetSmoothScroll()
      }
      const taken = isWheelNotch(e)
        ? { lines: Math.sign(delta) * NOTCH_ROWS, carry: 0 }
        : takeWholeLines(appCarry, delta)
      appCarry = taken.carry
      forwardAppWheel(taken.lines, e.clientX, e.clientY)
      return
    }
    appCarry = 0
    if (isWheelNotch(e)) {
      coast = null
      smoothActive = true
      gterm.scrollGlide(delta)
      return
    }
    coast = coastStep(coast, delta * cellHeight, e.timeStamp)
    if (coast.coasting) {
      gterm.settleSmoothScroll()
    } else {
      smoothActive = true
      gterm.scrollSmooth(delta)
    }
  }

  let touchY: number | null = null
  let swiping = false
  const onTouchStart = (e: TouchEvent) => {
    touchY = e.touches.length === 1 ? e.touches[0].clientY : null
    swiping = false
  }
  const onTouchMove = (e: TouchEvent) => {
    if (touchY === null || e.touches.length !== 1) return
    const { clientX, clientY } = e.touches[0]
    if (!swiping && Math.abs(clientY - touchY) < TAP_SLOP_PX) return
    swiping = true
    e.preventDefault()
    const deltaY = touchY - clientY
    touchY = clientY
    const state = getState()
    const alternateScreen = state?.screen === "alternate"
    const mouseTracking = (state?.modes?.mouseTrackingMode ?? "none") !== "none"
    const delta = deltaY / rowPx()
    if (wheelOwner({ alternateScreen, mouseTracking, shift: false }) === "app") {
      const taken = takeWholeLines(appCarry, delta)
      appCarry = taken.carry
      forwardAppWheel(taken.lines, clientX, clientY)
      return
    }
    smoothActive = true
    gterm.scrollSmooth(delta)
  }
  const onTouchEnd = () => {
    touchY = null
    if (smoothActive) gterm.settleSmoothScroll()
  }

  el.addEventListener("wheel", onWheel, { capture: true, passive: false })
  el.addEventListener("touchstart", onTouchStart, { passive: true })
  el.addEventListener("touchmove", onTouchMove, { passive: false })
  el.addEventListener("touchend", onTouchEnd)
  el.addEventListener("touchcancel", onTouchEnd)

  return {
    reset,
    dispose() {
      el.removeEventListener("wheel", onWheel, { capture: true })
      el.removeEventListener("touchstart", onTouchStart)
      el.removeEventListener("touchmove", onTouchMove)
      el.removeEventListener("touchend", onTouchEnd)
      el.removeEventListener("touchcancel", onTouchEnd)
      reset()
    },
  }
}
