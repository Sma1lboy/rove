import type { Terminal } from "@xterm/xterm"
import { createEdgeStrips } from "./term-edge.ts"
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

export interface SmoothScroll {
  by(lines: number): boolean
  glide(lines: number): void
  settle(): void
  reset(): void
  dispose(): void
}

class SmoothScroller implements SmoothScroll {
  private carry = 0
  private pending = 0
  private glideFrame = 0
  private glideAt = 0
  private settleTimer: number | null = null
  private transitionTimer: number | null = null
  private dirty = false
  private readonly edge
  private readonly rendered

  constructor(
    private readonly term: Terminal,
    private readonly onMove: () => void,
  ) {
    this.edge = createEdgeStrips(term)
    this.rendered = term.onRender(() => {
      if (this.dirty) this.paint()
      else this.edge.refresh()
    })
  }

  private screen(): HTMLElement | null {
    return this.term.element?.querySelector<HTMLElement>(".xterm-screen") ?? null
  }

  private rowPx(): number {
    const el = this.screen()
    return el && this.term.rows > 0 ? el.clientHeight / this.term.rows || FALLBACK_ROW_PX : FALLBACK_ROW_PX
  }

  private paint(): void {
    this.dirty = false
    const el = this.screen()
    if (!el) return
    const row = this.rowPx()
    el.style.transform = this.carry === 0 ? "" : `translateY(${-this.carry * row}px)`
    if (this.carry !== 0) this.edge.show(-this.carry * row, row)
    else if (el.style.transition !== "") this.edge.show(0, row)
    else this.edge.hide()
  }

  private request(): void {
    this.dirty = true
    requestAnimationFrame(() => {
      if (this.dirty) this.paint()
    })
  }

  private endTransition = (): void => {
    if (this.transitionTimer !== null) window.clearTimeout(this.transitionTimer)
    this.transitionTimer = null
    const el = this.screen()
    if (el) el.style.transition = ""
    this.edge.transition("")
    if (this.carry === 0) this.edge.hide()
  }

  private takeOverTransition(): void {
    if (this.transitionTimer === null) return
    const el = this.screen()
    if (el) {
      const shown = new DOMMatrix(getComputedStyle(el).transform).m42
      this.carry = -shown / this.rowPx()
    }
    this.endTransition()
  }

  private armSettle(): void {
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer)
    this.settleTimer = window.setTimeout(this.settle, SETTLE_AFTER_MS)
  }

  settle = (): void => {
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer)
    this.settleTimer = null
    if (this.carry === 0) return
    const el = this.screen()
    this.carry = 0
    if (!el) return
    el.style.transition = `transform ${SETTLE_MS}ms ease-out`
    this.edge.transition(`clip-path ${SETTLE_MS}ms ease-out`)
    this.paint()
    this.transitionTimer = window.setTimeout(this.endTransition, SETTLE_MS + 40)
  }

  by = (lines: number): boolean => {
    if (lines === 0) return true
    this.takeOverTransition()
    const step = scrollStep(this.carry, lines)
    const buffer = this.term.buffer.active
    const from = buffer.viewportY
    if (step.lines !== 0) {
      this.onMove()
      this.term.scrollLines(step.lines)
    }
    const blocked = step.lines !== 0 && buffer.viewportY - from !== step.lines
    this.carry = blocked ? 0 : edgeCarry(step.carry, buffer)
    this.request()
    this.armSettle()
    return !blocked && this.carry === step.carry
  }

  private glideFrameTick = (now: number): void => {
    this.glideFrame = 0
    const part = glideStep(this.pending, now - this.glideAt)
    this.glideAt = now
    this.pending -= part
    if (!this.by(part)) this.pending = 0
    if (this.pending !== 0) this.glideFrame = requestAnimationFrame(this.glideFrameTick)
  }

  glide(lines: number): void {
    if (Math.sign(lines) !== Math.sign(this.pending)) this.pending = 0
    this.pending += lines
    if (!this.glideFrame) {
      this.glideAt = performance.now()
      this.glideFrame = requestAnimationFrame(this.glideFrameTick)
    }
  }

  reset = (): void => {
    this.pending = 0
    if (this.glideFrame) cancelAnimationFrame(this.glideFrame)
    this.glideFrame = 0
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer)
    this.settleTimer = null
    this.endTransition()
    this.carry = 0
    this.paint()
  }

  dispose(): void {
    this.rendered.dispose()
    this.reset()
    this.edge.dispose()
  }
}

export function createSmoothScroll(term: Terminal, onMove: () => void): SmoothScroll {
  return new SmoothScroller(term, onMove)
}

const NOTCH_ROWS = 3

export function attachWheelScroll(el: HTMLElement, term: Terminal, scroll: SmoothScroll): () => void {
  let coast: CoastState | null = null
  let carry = 0
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const alternateScreen = term.buffer.active.type === "alternate"
    const mouseTracking = term.modes.mouseTrackingMode !== "none"
    e.preventDefault()
    e.stopPropagation()
    const screen = term.element?.querySelector<HTMLElement>(".xterm-screen")
    const cellHeight = screen && term.rows > 0 ? screen.clientHeight / term.rows : 0
    const delta = wheelDelta(e, cellHeight || FALLBACK_ROW_PX, term.rows)
    if (wheelOwner({ alternateScreen, mouseTracking, shift: e.shiftKey }) === "app") {
      scroll.reset()
      const taken = isWheelNotch(e) ? { lines: Math.sign(delta) * NOTCH_ROWS, carry: 0 } : takeWholeLines(carry, delta)
      carry = taken.carry
      const lines = Math.max(-term.rows, Math.min(term.rows, taken.lines))
      if (lines === 0) return
      const box = screen?.getBoundingClientRect()
      const col = box && term.cols > 0 ? Math.floor(((e.clientX - box.left) / box.width) * term.cols) + 1 : 1
      const row = box && term.rows > 0 ? Math.floor(((e.clientY - box.top) / box.height) * term.rows) + 1 : 1
      const applicationCursorKeys = term.modes.applicationCursorKeysMode
      term.input(appWheel({ mouseTracking, applicationCursorKeys }, lines, col, row), false)
      return
    }
    carry = 0
    if (isWheelNotch(e)) {
      coast = null
      scroll.glide(delta)
      return
    }
    coast = coastStep(coast, delta * (cellHeight || FALLBACK_ROW_PX), e.timeStamp)
    if (coast.coasting) scroll.settle()
    else scroll.by(delta)
  }
  el.addEventListener("wheel", onWheel, { capture: true, passive: false })
  return () => el.removeEventListener("wheel", onWheel, { capture: true })
}
