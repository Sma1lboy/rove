import type { TerminalBufferState } from "@gespenst/core/headless"
import { edgeCarry, glideStep, scrollStep } from "../terminal/xterm/term-scroll.ts"

const SETTLE_AFTER_MS = 140
const SETTLE_MS = 90
const SETTLE_EPSILON = 0.002
const MAX_GLIDE_DT_MS = 100

export interface ScrollTarget {
  bufferState(): TerminalBufferState
  scrollLines(delta: number): void
}

export interface EdgeRowSpec {
  readonly bufferIndex: number
  readonly rowY: number
  readonly side: "top" | "bottom"
}

export interface SmoothScrollStep {
  readonly scrolled: boolean
  readonly carryChanged: boolean
  readonly moved: boolean
}

export interface SmoothScrollOptions {
  readonly onNeedRender: () => void
  readonly now?: () => number
  readonly setTimer?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer?: (id: ReturnType<typeof setTimeout>) => void
}

export function edgeRowSpec(state: TerminalBufferState, offsetY: number): EdgeRowSpec | null {
  if (offsetY === 0 || state.screen === "alternate") return null
  if (offsetY > 0) {
    const bufferIndex = state.viewportY - 1
    return bufferIndex >= 0 ? { bufferIndex, rowY: -1, side: "top" } : null
  }
  const bufferIndex = state.viewportY + state.viewportLength
  return bufferIndex < state.totalRows ? { bufferIndex, rowY: state.viewportLength, side: "bottom" } : null
}

export class SmoothScrollController {
  private carryValue = 0
  private pending = 0
  private gliding = false
  private glideAt = 0
  private settling: { readonly from: number; readonly startAt: number } | null = null
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private readonly onNeedRender: () => void
  private readonly now: () => number
  private readonly setTimer: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>
  private readonly clearTimer: (id: ReturnType<typeof setTimeout>) => void

  constructor(opts: SmoothScrollOptions) {
    this.onNeedRender = opts.onNeedRender
    this.now = opts.now ?? (() => performance.now())
    this.setTimer = opts.setTimer ?? ((cb, ms) => setTimeout(cb, ms))
    this.clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id))
  }

  get carry(): number {
    return this.carryValue
  }

  get animating(): boolean {
    return this.gliding || this.settling !== null
  }

  pixelOffset(cellHeight: number): number {
    return Math.round(-this.carryValue * cellHeight) || 0
  }

  by(delta: number, target: ScrollTarget): SmoothScrollStep {
    if (delta === 0) return { scrolled: false, carryChanged: false, moved: true }
    this.gliding = false
    this.pending = 0
    return this.applyDelta(delta, target)
  }

  glide(delta: number): void {
    if (delta === 0) return
    this.settling = null
    this.clearSettleTimer()
    if (Math.sign(delta) !== Math.sign(this.pending)) this.pending = 0
    this.pending += delta
    if (!this.gliding) {
      this.gliding = true
      this.glideAt = this.now()
    }
    this.onNeedRender()
  }

  settle(): void {
    this.clearSettleTimer()
    if (this.carryValue === 0 || this.gliding || this.settling !== null) return
    this.settling = { from: this.carryValue, startAt: this.now() }
    this.onNeedRender()
  }

  reset(): boolean {
    const changed = this.carryValue !== 0
    this.carryValue = 0
    this.pending = 0
    this.gliding = false
    this.settling = null
    this.clearSettleTimer()
    return changed
  }

  clamp(state: TerminalBufferState): boolean {
    if (state.screen === "alternate") return this.reset()
    const next = edgeCarry(this.carryValue, { baseY: state.scrollbackRows, viewportY: state.viewportY })
    if (next === this.carryValue) return false
    this.carryValue = next
    if (next === 0) {
      this.settling = null
      this.clearSettleTimer()
    }
    return true
  }

  tick(target: ScrollTarget): { readonly scrolled: boolean; readonly carryChanged: boolean } {
    const now = this.now()
    if (this.gliding) {
      const dt = Math.max(0, Math.min(MAX_GLIDE_DT_MS, now - this.glideAt))
      this.glideAt = now
      if (dt === 0) return { scrolled: false, carryChanged: false }
      const part = glideStep(this.pending, dt)
      this.pending -= part
      const res = this.applyDelta(part, target)
      if (!res.moved) this.pending = 0
      if (this.pending === 0) {
        this.gliding = false
        if (this.carryValue !== 0) this.armSettle()
      }
      return { scrolled: res.scrolled, carryChanged: res.carryChanged }
    }
    if (this.settling !== null) {
      const prev = this.carryValue
      const progress = Math.min(1, Math.max(0, (now - this.settling.startAt) / SETTLE_MS))
      const eased = 1 - (1 - progress) ** 3
      const next = progress >= 1 ? 0 : this.settling.from * (1 - eased)
      if (progress >= 1 || Math.abs(next) < SETTLE_EPSILON) {
        this.carryValue = 0
        this.settling = null
      } else {
        this.carryValue = next
      }
      return { scrolled: false, carryChanged: this.carryValue !== prev }
    }
    return { scrolled: false, carryChanged: false }
  }

  dispose(): void {
    this.reset()
  }

  private applyDelta(delta: number, target: ScrollTarget): SmoothScrollStep {
    this.settling = null
    const before = target.bufferState()
    if (before.screen === "alternate") {
      return { scrolled: false, carryChanged: this.reset(), moved: false }
    }
    const prevCarry = this.carryValue
    const step = scrollStep(this.carryValue, delta)
    let scrolled = false
    let after = before
    if (step.lines !== 0) {
      target.scrollLines(step.lines)
      after = target.bufferState()
      scrolled = after.viewportY !== before.viewportY
    }
    const blocked = step.lines !== 0 && after.viewportY - before.viewportY !== step.lines
    const nextCarry = blocked ? 0 : edgeCarry(step.carry, { baseY: after.scrollbackRows, viewportY: after.viewportY })
    this.carryValue = nextCarry
    if (nextCarry !== 0 && !this.gliding) this.armSettle()
    else if (nextCarry === 0) this.clearSettleTimer()
    return { scrolled, carryChanged: nextCarry !== prevCarry, moved: !blocked && nextCarry === step.carry }
  }

  private armSettle(): void {
    this.clearSettleTimer()
    this.settleTimer = this.setTimer(() => {
      this.settleTimer = null
      this.settle()
    }, SETTLE_AFTER_MS)
  }

  private clearSettleTimer(): void {
    if (this.settleTimer !== null) {
      this.clearTimer(this.settleTimer)
      this.settleTimer = null
    }
  }
}
