import type { TerminalBufferState } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import {
  type CoastState,
  appWheel,
  coastStep,
  edgeCarry,
  glideStep,
  isWheelNotch,
  scrollStep,
  takeWholeLines,
  wheelDelta,
  wheelOwner,
} from "./term-scroll.ts"

const SETTLE_AFTER_MS = 140
const SETTLE_MS = 90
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
  let carry = 0
  let pending = 0
  let glideFrame = 0
  let glideAt = 0
  let settleTimer: number | null = null
  let transitionTimer: number | null = null
  let dirty = false
  let coast: CoastState | null = null
  let appCarry = 0

  const canvases = (): HTMLElement[] =>
    Array.from(gterm.element.querySelectorAll<HTMLElement>("canvas.gespenst__canvas"))

  const rowPx = () => {
    const rows = gterm.geometry.rows
    const h = gterm.element.clientHeight
    return rows > 0 && h > 0 ? h / rows : FALLBACK_ROW_PX
  }

  const paint = () => {
    dirty = false
    const row = rowPx()
    const transform = carry === 0 ? "" : `translateY(${-carry * row}px)`
    for (const c of canvases()) c.style.transform = transform
  }

  const request = () => {
    dirty = true
    requestAnimationFrame(() => {
      if (dirty) paint()
    })
  }

  const endTransition = () => {
    if (transitionTimer !== null) window.clearTimeout(transitionTimer)
    transitionTimer = null
    for (const c of canvases()) c.style.transition = ""
  }

  const takeOverTransition = () => {
    if (transitionTimer === null) return
    const first = canvases()[0]
    if (first) {
      const shown = new DOMMatrix(getComputedStyle(first).transform).m42
      carry = -shown / rowPx()
    }
    endTransition()
  }

  const armSettle = () => {
    if (settleTimer !== null) window.clearTimeout(settleTimer)
    settleTimer = window.setTimeout(settle, SETTLE_AFTER_MS)
  }

  function settle(): void {
    if (settleTimer !== null) window.clearTimeout(settleTimer)
    settleTimer = null
    if (carry === 0) return
    carry = 0
    for (const c of canvases()) c.style.transition = `transform ${SETTLE_MS}ms ease-out`
    paint()
    transitionTimer = window.setTimeout(endTransition, SETTLE_MS + 40)
  }

  const by = (lines: number): boolean => {
    if (lines === 0) return true
    takeOverTransition()
    const step = scrollStep(carry, lines)
    if (step.lines !== 0) gterm.scrollLines(step.lines)
    const state = getState()
    const baseY = state?.scrollbackRows ?? 0
    const viewportY = Math.max(0, Math.min(baseY, (state?.viewportY ?? baseY) + step.lines))
    const blocked =
      step.lines !== 0 &&
      ((step.lines < 0 && (state?.viewportY ?? 0) <= 0) || (step.lines > 0 && (state?.viewportY ?? baseY) >= baseY))
    carry = blocked ? 0 : edgeCarry(step.carry, { baseY, viewportY })
    request()
    armSettle()
    return !blocked && carry === step.carry
  }

  const glideFrameTick = (now: number) => {
    glideFrame = 0
    const part = glideStep(pending, now - glideAt)
    glideAt = now
    pending -= part
    if (!by(part)) pending = 0
    if (pending !== 0) glideFrame = requestAnimationFrame(glideFrameTick)
  }

  const stopGlide = () => {
    pending = 0
    if (glideFrame) cancelAnimationFrame(glideFrame)
    glideFrame = 0
  }

  const reset = () => {
    stopGlide()
    if (settleTimer !== null) window.clearTimeout(settleTimer)
    settleTimer = null
    endTransition()
    carry = 0
    paint()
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
      reset()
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
      if (Math.sign(delta) !== Math.sign(pending)) pending = 0
      pending += delta
      if (!glideFrame) {
        glideAt = performance.now()
        glideFrame = requestAnimationFrame(glideFrameTick)
      }
      return
    }
    coast = coastStep(coast, delta * cellHeight, e.timeStamp)
    if (coast.coasting) settle()
    else by(delta)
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
    by(delta)
  }
  const onTouchEnd = () => {
    touchY = null
    settle()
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
