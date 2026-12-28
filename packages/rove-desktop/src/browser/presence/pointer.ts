import type { BrowserBounds } from "../browser-protocol"
import type { Overlay } from "./overlay"
import { CURSOR_SIZE, CURSOR_TIP } from "./presence-pages"
import type { Point } from "./presence-state"

const ENTER = { x: 56, y: 44 }
const TICK_MS = 8
const PARK_MS = 200

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))

export class Pointer {
  on = false
  bounds: BrowserBounds | null = null
  private pos: Point | null = null
  private glide: ReturnType<typeof setInterval> | undefined
  private badgeOff: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly overlay: () => Overlay | null,
    private readonly scale: () => number,
    private readonly still: () => boolean,
    private readonly stage: () => BrowserBounds | null,
  ) {}

  run(script: string): void {
    void this.overlay()?.run(script)
  }

  reset(): void {
    this.stop()
    this.on = false
    this.pos = null
  }

  show(at: Point | null, stage: BrowserBounds | null, cut = false): void {
    const cursor = this.overlay()
    if (!cursor) return
    if (!at || !stage) {
      if (!this.on) return
      this.reset()
      const park = () => {
        if (this.on) return
        if (stage) cursor.place({ x: stage.x, y: stage.y, width: 1, height: 1 })
        else cursor.show(false)
      }
      void cursor.run("hide()")
      if (cut || !stage) park()
      else setTimeout(park, PARK_MS)
      return
    }
    if (!this.on || cut) {
      this.on = true
      this.stop()
      const from = { x: at.x + ENTER.x * this.scale(), y: at.y + ENTER.y * this.scale() }
      this.pos = { x: Math.min(from.x, stage.width - 4), y: Math.min(from.y, stage.height - 4) }
      this.place(this.pos, stage, true)
      cursor.show(true)
      void cursor.run("show()")
    }
    if (this.glide === undefined && this.pos && (this.pos.x !== at.x || this.pos.y !== at.y)) this.moveTo(at)
  }

  moveTo(to: Point, rush = false): number {
    const stage = this.stage()
    if (!stage || !this.overlay()) return 0
    const from = this.pos ?? to
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    this.stop()
    if (distance < 1 || this.still()) {
      this.pos = to
      this.place(to, stage, true)
      return 0
    }
    const took = Math.round(rush ? clamp(60 + distance * 0.1, 80, 130) : clamp(130 + distance * 0.3, 170, 300))
    const bow = Math.min(26, distance * 0.08) * (to.x >= from.x ? -1 : 1)
    const nx = -(to.y - from.y) / distance
    const ny = (to.x - from.x) / distance
    const began = Date.now()
    this.run("shift(0, 0)")
    this.glide = setInterval(() => {
      const live = this.stage()
      const t = Math.min(1, (Date.now() - began) / took)
      const eased = 1 - (1 - t) ** 3
      const arc = Math.sin(Math.PI * eased) * bow
      this.pos = { x: from.x + (to.x - from.x) * eased + nx * arc, y: from.y + (to.y - from.y) * eased + ny * arc }
      if (!live || t >= 1) {
        this.stop()
        this.pos = to
      }
      if (live) this.place(this.pos, live, t >= 1)
    }, TICK_MS)
    return took
  }

  badge(kind: string | null, text = ""): void {
    clearTimeout(this.badgeOff)
    if (this.on) this.run(`badge(${JSON.stringify(kind)}, ${JSON.stringify(text)})`)
  }

  dropBadge(ms: number): void {
    clearTimeout(this.badgeOff)
    this.badgeOff = setTimeout(() => this.badge(null), ms)
  }

  private place(at: Point, stage: BrowserBounds, settle = false): void {
    const cursor = this.overlay()
    if (!cursor) return
    const scale = this.scale()
    const tip = CURSOR_TIP * scale
    const size = CURSOR_SIZE * scale
    const x = Math.max(0, at.x - tip)
    const y = Math.max(0, at.y - tip)
    this.bounds = {
      x: Math.round(stage.x + x),
      y: Math.round(stage.y + y),
      width: Math.max(1, Math.round(Math.min(size, stage.width - x))),
      height: Math.max(1, Math.round(Math.min(size, stage.height - y))),
    }
    cursor.place(this.bounds)
    if (settle) void cursor.run(`shift(${(at.x - tip - x) / scale}, ${(at.y - tip - y) / scale})`)
  }

  private stop(): void {
    clearInterval(this.glide)
    this.glide = undefined
  }
}
