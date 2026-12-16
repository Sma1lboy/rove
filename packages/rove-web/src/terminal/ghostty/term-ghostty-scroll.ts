import type { TerminalBufferState } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import {
  type CoastState,
  appWheel,
  coastStep,
  isWheelNotch,
  takeWholeLines,
  wheelDelta,
  wheelOwner,
} from "../xterm/term-scroll.ts"

const FALLBACK_ROW_PX = 15
const NOTCH_ROWS = 3
const TAP_SLOP_PX = 6

export interface GhosttyScrollHandle {
  reset(): void
  dispose(): void
}

class GhosttyScrollController implements GhosttyScrollHandle {
  private coast: CoastState | null = null
  private appCarry = 0
  private smoothActive = false
  private touchY: number | null = null
  private swiping = false

  constructor(
    private readonly el: HTMLElement,
    private readonly gterm: GhosttyTerminal,
    private readonly getState: () => TerminalBufferState | null,
    private readonly sendInput: (data: string) => void,
  ) {
    el.addEventListener("wheel", this.onWheel, { capture: true, passive: false })
    el.addEventListener("touchstart", this.onTouchStart, { passive: true })
    el.addEventListener("touchmove", this.onTouchMove, { passive: false })
    el.addEventListener("touchend", this.onTouchEnd)
    el.addEventListener("touchcancel", this.onTouchEnd)
  }

  private rowPx(): number {
    const rows = this.gterm.geometry.rows
    const h = this.gterm.element.clientHeight
    return rows > 0 && h > 0 ? h / rows : FALLBACK_ROW_PX
  }

  reset = (): void => {
    this.coast = null
    this.appCarry = 0
    if (this.smoothActive) {
      this.smoothActive = false
      this.gterm.resetSmoothScroll()
    }
  }

  private forwardAppWheel(lines: number, clientX: number, clientY: number): void {
    const { cols, rows } = this.gterm.geometry
    const clamped = Math.max(-rows, Math.min(rows, lines))
    if (clamped === 0) return
    const box = this.gterm.element.getBoundingClientRect()
    const col = box.width > 0 && cols > 0 ? Math.floor(((clientX - box.left) / box.width) * cols) + 1 : 1
    const row = box.height > 0 && rows > 0 ? Math.floor(((clientY - box.top) / box.height) * rows) + 1 : 1
    const modes = this.getState()?.modes
    const mouseTracking = (modes?.mouseTrackingMode ?? "none") !== "none"
    const applicationCursorKeys = modes?.applicationCursorKeysMode ?? false
    this.sendInput(appWheel({ mouseTracking, applicationCursorKeys }, clamped, col, row))
  }

  private onWheel = (e: WheelEvent): void => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const state = this.getState()
    const alternateScreen = state?.screen === "alternate"
    const mouseTracking = (state?.modes?.mouseTrackingMode ?? "none") !== "none"
    e.preventDefault()
    e.stopImmediatePropagation()
    const cellHeight = this.rowPx()
    const rows = this.gterm.geometry.rows
    const delta = wheelDelta(e, cellHeight, rows)
    if (wheelOwner({ alternateScreen, mouseTracking, shift: e.shiftKey }) === "app") {
      if (this.smoothActive) {
        this.smoothActive = false
        this.gterm.resetSmoothScroll()
      }
      const taken = isWheelNotch(e)
        ? { lines: Math.sign(delta) * NOTCH_ROWS, carry: 0 }
        : takeWholeLines(this.appCarry, delta)
      this.appCarry = taken.carry
      this.forwardAppWheel(taken.lines, e.clientX, e.clientY)
      return
    }
    this.appCarry = 0
    if (isWheelNotch(e)) {
      this.coast = null
      this.smoothActive = true
      this.gterm.scrollGlide(delta)
      return
    }
    this.coast = coastStep(this.coast, delta * cellHeight, e.timeStamp)
    if (this.coast.coasting) {
      this.gterm.settleSmoothScroll()
    } else {
      this.smoothActive = true
      this.gterm.scrollSmooth(delta)
    }
  }

  private onTouchStart = (e: TouchEvent): void => {
    this.touchY = e.touches.length === 1 ? e.touches[0].clientY : null
    this.swiping = false
  }

  private onTouchMove = (e: TouchEvent): void => {
    if (this.touchY === null || e.touches.length !== 1) return
    const { clientX, clientY } = e.touches[0]
    if (!this.swiping && Math.abs(clientY - this.touchY) < TAP_SLOP_PX) return
    this.swiping = true
    e.preventDefault()
    const deltaY = this.touchY - clientY
    this.touchY = clientY
    const state = this.getState()
    const alternateScreen = state?.screen === "alternate"
    const mouseTracking = (state?.modes?.mouseTrackingMode ?? "none") !== "none"
    const delta = deltaY / this.rowPx()
    if (wheelOwner({ alternateScreen, mouseTracking, shift: false }) === "app") {
      const taken = takeWholeLines(this.appCarry, delta)
      this.appCarry = taken.carry
      this.forwardAppWheel(taken.lines, clientX, clientY)
      return
    }
    this.smoothActive = true
    this.gterm.scrollSmooth(delta)
  }

  private onTouchEnd = (): void => {
    this.touchY = null
    if (this.smoothActive) this.gterm.settleSmoothScroll()
  }

  dispose(): void {
    this.el.removeEventListener("wheel", this.onWheel, { capture: true })
    this.el.removeEventListener("touchstart", this.onTouchStart)
    this.el.removeEventListener("touchmove", this.onTouchMove)
    this.el.removeEventListener("touchend", this.onTouchEnd)
    this.el.removeEventListener("touchcancel", this.onTouchEnd)
    this.reset()
  }
}

export function attachGhosttyScroll(
  el: HTMLElement,
  gterm: GhosttyTerminal,
  getState: () => TerminalBufferState | null,
  sendInput: (data: string) => void,
): GhosttyScrollHandle {
  return new GhosttyScrollController(el, gterm, getState, sendInput)
}
