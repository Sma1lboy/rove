import * as electron from "electron"
import type { BrowserActionKind, BrowserBounds } from "../browser-protocol"
import type { ManagedTab } from "../browser-tab"
import type { PointKind } from "../page-target"
import type { BrowserViewHost } from "../view-host"
import type { Overlay, OverlayFactory } from "./overlay"
import { DEFAULT_LOOK, type PresenceLook } from "./presence-look"
import { CURSOR_PAGE, CURSOR_SIZE, CURSOR_TIP, HUD_HEIGHT, HUD_PAD, HUD_PAGE } from "./presence-pages"
import {
  BADGE,
  ERROR_MS,
  KEY_NAME,
  PEEK_MS,
  PRESSES,
  type Point,
  type PresenceInfo,
  type Shown,
  type TabState,
  deadline,
  explain,
  freshState,
  pointLabel,
  sayLater,
  shownFor,
  startLabel,
} from "./presence-state"

const COALESCE_MS = 40
const BADGE_MS = 350
const PRESS_MS = 180
const RUSH_PRESS_MS = 50
const RUSH_GAP_MS = 300
const HUD_GAP = 16
const HUD_EXIT_MS = 120
const HUD_TALL = 100
const ENTER = { x: 56, y: 44 }
const DODGE = 56
const TICK_MS = 8

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class BrowserPresence {
  private look: PresenceLook = DEFAULT_LOOK
  private readonly states = new Map<string, TabState>()
  private cursor: Overlay | null = null
  private hud: Overlay | null = null
  private current: TabState | null = null
  private pos: Point | null = null
  private shown: Shown | null = null
  private hudBounds: BrowserBounds | null = null
  private cursorBounds: BrowserBounds | null = null
  private cursorOn = false
  private raised = false
  private side: "top" | "bottom" = "bottom"
  private drawnSide: "top" | "bottom" = "bottom"
  private glide: ReturnType<typeof setInterval> | undefined
  private wake: ReturnType<typeof setTimeout> | undefined
  private soon: ReturnType<typeof setTimeout> | undefined
  private hudExit: ReturnType<typeof setTimeout> | undefined
  private badgeOff: ReturnType<typeof setTimeout> | undefined
  private hudSeq = 0
  private pointedAt = 0

  constructor(
    private readonly host: BrowserViewHost,
    private readonly create: OverlayFactory | null,
    private readonly on: {
      readonly take: (tab: ManagedTab) => void
      readonly back: (tab: ManagedTab) => void
    },
  ) {}

  setLook(look: PresenceLook): void {
    this.look = look
    const vars = JSON.stringify(look.vars)
    void this.cursor?.run(`look(${vars})`)
    void this.hud?.run(`look(${vars})`)
    this.refresh()
  }

  act(tab: ManagedTab, kind: BrowserActionKind, detail: string): void {
    if (!this.create) return
    const state = this.stateOf(tab)
    state.busy = true
    state.touchedAt = Date.now()
    state.error = undefined
    const wait = startLabel(state, kind, detail, this.look.labels)
    const turn = state.turn
    if (wait)
      setTimeout(() => {
        if (state.turn === turn && state.busy && sayLater(state)) this.refresh()
      }, wait)
    if (kind === "press" || kind === "scroll") {
      this.refresh()
      this.badge(state, kind, kind === "press" ? (KEY_NAME[detail] ?? detail.slice(0, 6)) : undefined)
    } else {
      if (kind === "nav") this.badge(state, null)
      this.later()
    }
  }

  async point(tab: ManagedTab, at: Point | null, kind: PointKind, name: string): Promise<void> {
    if (!this.create) return
    try {
      const state = this.stateOf(tab)
      pointLabel(state, kind, name, this.look.labels)
      const stage = this.stageOf(state)
      if (!stage || tab.owner !== "agent") return
      if (!at) {
        this.badge(state, null)
        this.refresh()
        return
      }
      const zoom = tab.view.webContents.getZoomFactor()
      const to = { x: clamp(at.x * zoom, 0, stage.width), y: clamp(at.y * zoom, 0, stage.height) }
      state.at = to
      this.dodge(to, stage)
      this.refresh()
      if (this.current !== state || !this.cursor?.ready()) return
      const rush = Date.now() - this.pointedAt < RUSH_GAP_MS
      const took = this.moveTo(to, rush)
      if (took > 0) await pause(took)
      this.pointedAt = Date.now()
      if (this.current !== state) return
      if (kind !== "move") this.badge(state, BADGE[kind] ?? null)
      if (!PRESSES.has(kind)) return
      void this.cursor.run("press()")
      if (!this.still()) await pause(rush ? RUSH_PRESS_MS : PRESS_MS)
      this.pointedAt = Date.now()
    } catch {}
  }

  follow(tab: ManagedTab): void {
    const from = tab.openerId ? this.states.get(tab.openerId) : undefined
    if (!this.create || !from?.touchedAt || tab.owner !== "agent") return
    const state = this.stateOf(tab)
    state.touchedAt = state.settledAt = Date.now()
    this.refresh()
  }

  settle(tab: ManagedTab, error?: string): void {
    const state = this.states.get(tab.id)
    if (!state || (!state.busy && !error)) return
    state.busy = state.open = false
    state.later = undefined
    state.settledAt = Date.now()
    if (error && tab.owner === "agent") {
      const raw = error.replace(/\s+/g, " ").trim().slice(0, 200)
      state.error = { text: explain(raw, this.look.labels), raw, until: state.settledAt + ERROR_MS }
      if (state === this.current && this.cursorOn) void this.cursor?.run("fail()")
    }
    clearTimeout(this.badgeOff)
    this.badgeOff = setTimeout(() => this.badge(state, null), BADGE_MS)
    this.later()
  }

  changed(tab: ManagedTab): void {
    if (!this.create) return
    const state = this.stateOf(tab)
    state.touchedAt = Date.now()
    state.error = undefined
    this.raised = false
    this.refresh()
  }

  sync(): void {
    if (this.states.size === 0) return
    this.raised = false
    this.refresh()
  }

  forget(tab: ManagedTab): void {
    const state = this.states.get(tab.id)
    if (!state) return
    this.states.delete(tab.id)
    const opener = tab.openerId ? this.states.get(tab.openerId) : undefined
    if (opener && state.touchedAt) {
      opener.at = null
      opener.touchedAt = Date.now()
      opener.saidAt = 0
      opener.open = false
      if (!opener.busy) opener.settledAt = opener.touchedAt
    }
    if (this.current === state) this.current = null
    this.refresh()
  }

  detach(): void {
    this.stop()
    for (const overlay of [this.cursor, this.hud]) {
      if (!overlay) continue
      try {
        this.host.window?.contentView.removeChildView(overlay.view)
      } catch {}
      overlay.close()
    }
    this.cursor = this.hud = this.current = this.pos = this.shown = null
    this.cursorOn = this.raised = false
  }

  info(): PresenceInfo {
    return {
      tab: this.current?.tab.id ?? null,
      hud: this.shown,
      hudBounds: this.shown ? this.hudBounds : null,
      side: this.drawnSide,
      cursor: this.cursorOn,
      cursorBounds: this.cursorOn ? this.cursorBounds : null,
    }
  }

  async capture(): Promise<{ cursor: Buffer | null; hud: Buffer | null }> {
    return {
      cursor: this.cursorOn && this.cursor ? await this.cursor.capture() : null,
      hud: this.shown && this.hud ? await this.hud.capture() : null,
    }
  }

  private stateOf(tab: ManagedTab): TabState {
    let state = this.states.get(tab.id)
    if (!state) {
      state = freshState(tab, this.look.labels.working)
      this.states.set(tab.id, state)
      const made = state
      for (const event of ["did-navigate", "did-navigate-in-page"] as const)
        tab.view?.webContents?.on?.(event as "did-navigate", () => this.turned(made))
    }
    return state
  }

  private turned(state: TabState): void {
    if (this.states.get(state.tab.id) !== state) return
    if (state === this.current) void this.cursor?.run("calm()")
    state.at = null
    if (state.kind !== "nav") {
      state.saidAt = 0
      state.open = false
    }
    this.refresh()
  }

  private dodge(to: Point, stage: BrowserBounds): void {
    const scale = this.scale()
    const band = (HUD_GAP + HUD_HEIGHT + DODGE) * scale
    const reach = (this.hudBounds?.width ?? 320 * scale) / 2 + DODGE * scale
    const under = stage.height >= band * 3 && Math.abs(to.x - stage.width / 2) < reach && to.y > stage.height - band
    this.side = under ? "top" : "bottom"
  }

  private stageOf(state: TabState): BrowserBounds | null {
    const win = this.host.window
    if (!win || win.isDestroyed() || !state.tab.visible || !state.tab.appliedBounds) return null
    if (win.isVisible?.() === false || win.isMinimized?.() === true) return null
    return state.tab.appliedBounds
  }

  private still(): boolean {
    return electron.systemPreferences?.getAnimationSettings?.().prefersReducedMotion === true
  }

  private scale(): number {
    const win = this.host.window
    return win && !win.isDestroyed() ? win.webContents.getZoomFactor() : 1
  }

  private pick(now: number): TabState | null {
    let best: TabState | null = null
    for (const state of this.states.values()) {
      if (!this.stageOf(state) || !shownFor(state, this.look.labels, now)) continue
      if (!best || state.touchedAt > best.touchedAt) best = state
    }
    return best
  }

  private later(): void {
    if (this.soon) return
    this.soon = setTimeout(() => {
      this.soon = undefined
      this.refresh()
    }, COALESCE_MS)
  }

  private views(): boolean {
    const win = this.host.window
    if (!this.create || !win || win.isDestroyed()) return false
    if (!this.cursor || !this.hud) {
      const vars = JSON.stringify(this.look.vars)
      this.hud = this.create(HUD_PAGE, (name) => this.link(name))
      this.cursor = this.create(CURSOR_PAGE, () => {})
      void this.hud.run(`look(${vars})`)
      void this.cursor.run(`look(${vars})`)
      this.raised = false
    }
    if (!this.raised) {
      win.contentView.addChildView(this.hud.view)
      win.contentView.addChildView(this.cursor.view)
      this.raised = true
    }
    const scale = this.scale()
    this.hud.zoom(scale)
    this.cursor.zoom(scale)
    return true
  }

  private link(name: string): void {
    const state = this.current
    if (!state) return
    if (name === "dismiss") {
      state.dismissedAt = state.tab.handoffAt
      this.refresh()
    } else if (name === "more") {
      state.peekUntil = Date.now() + PEEK_MS
      this.refresh()
    } else if (name === "act") {
      if (state.tab.owner === "agent") this.on.take(state.tab)
      else this.on.back(state.tab)
    }
  }

  private refresh(): void {
    clearTimeout(this.wake)
    const now = Date.now()
    const state = this.pick(now)
    const stage = state ? this.stageOf(state) : null
    if (!state || !stage || !this.views()) {
      this.current = null
      this.showHud(null, null)
      this.showCursor(null, null)
      return
    }
    const cut = !!this.current && this.current !== state
    this.current = state
    const shown = shownFor(state, this.look.labels, now)
    if (shown?.small) this.side = "bottom"
    this.showHud(shown, stage, cut)
    const pointer = shown && shown.phase !== "ask" && !shown.small ? state.at : null
    this.showCursor(pointer, stage, cut)
    const wait = deadline(state, now)
    if (wait !== null) this.wake = setTimeout(() => this.refresh(), wait + 5)
  }

  private showHud(shown: Shown | null, stage: BrowserBounds | null, cut = false): void {
    const hud = this.hud
    const was = cut ? null : this.shown
    this.shown = shown
    if (!hud) return
    clearTimeout(this.hudExit)
    if (cut) {
      hud.show(false)
      void hud.run("leave(true)")
    }
    if (!shown || !stage) {
      if (!was) return
      void hud.run("leave()")
      this.hudExit = setTimeout(() => hud.show(false), HUD_EXIT_MS)
      return
    }
    const scale = this.scale()
    const max = Math.max(120, Math.floor(stage.width / scale) - 2 * (HUD_PAD + 4))
    const seq = ++this.hudSeq
    const place = (width: number, height = HUD_HEIGHT + 2 * HUD_PAD) => {
      const w = Math.round(Math.min(width, max + 2 * HUD_PAD) * scale)
      const h = Math.round(height * scale)
      const inset = (HUD_GAP - HUD_PAD) * scale
      this.hudBounds = {
        x: Math.round(stage.x + (stage.width - w) / 2),
        y: Math.round(this.drawnSide === "top" ? stage.y + inset : stage.y + stage.height - h - inset),
        width: w,
        height: h,
      }
      hud.place(this.hudBounds)
      hud.show(true)
    }
    const flip = !!was && this.drawnSide !== this.side
    const same = !flip && was && JSON.stringify(was) === JSON.stringify(shown)
    if (same && this.hudBounds) {
      place(this.hudBounds.width / scale, this.hudBounds.height / scale)
      return
    }
    const before = !flip && this.hudBounds && was ? this.hudBounds.width / scale : 0
    const live = () => seq === this.hudSeq && !!this.shown
    const draw = () => {
      if (!live()) return
      this.drawnSide = this.side
      void hud.run(`render(${JSON.stringify({ ...this.shown, max, side: this.side })})`).then((size) => {
        if (!live()) return
        const { width = before || max + 2 * HUD_PAD, height } = (size ?? {}) as { width?: number; height?: number }
        if (width >= before) place(width, height)
        else setTimeout(() => live() && place(width, height), 280)
      })
      if (before) place(Math.max(before, max + 2 * HUD_PAD), HUD_TALL)
    }
    if (!flip) {
      draw()
      return
    }
    void hud.run("leave()")
    setTimeout(draw, HUD_EXIT_MS)
  }

  private showCursor(at: Point | null, stage: BrowserBounds | null, cut = false): void {
    const cursor = this.cursor
    if (!cursor) return
    if (!at || !stage) {
      if (!this.cursorOn) return
      this.cursorOn = false
      this.stop()
      this.pos = null
      const park = () => {
        if (this.cursorOn) return
        if (stage) cursor.place({ x: stage.x, y: stage.y, width: 1, height: 1 })
        else cursor.show(false)
      }
      void cursor.run("hide()")
      if (cut || !stage) park()
      else setTimeout(park, 200)
      return
    }
    if (!this.cursorOn || cut) {
      this.cursorOn = true
      this.stop()
      const from = { x: at.x + ENTER.x * this.scale(), y: at.y + ENTER.y * this.scale() }
      this.pos = { x: Math.min(from.x, stage.width - 4), y: Math.min(from.y, stage.height - 4) }
      this.placeCursor(this.pos, stage, true)
      cursor.show(true)
      void cursor.run("show()")
    }
    if (this.glide === undefined && this.pos && (this.pos.x !== at.x || this.pos.y !== at.y)) this.moveTo(at)
  }

  private moveTo(to: Point, rush = false): number {
    const state = this.current
    const stage = state ? this.stageOf(state) : null
    if (!stage || !this.cursor) return 0
    const from = this.pos ?? to
    const distance = Math.hypot(to.x - from.x, to.y - from.y)
    this.stop()
    if (distance < 1 || this.still()) {
      this.pos = to
      this.placeCursor(to, stage, true)
      return 0
    }
    const took = Math.round(rush ? clamp(60 + distance * 0.1, 80, 130) : clamp(130 + distance * 0.3, 170, 300))
    const bow = Math.min(26, distance * 0.08) * (to.x >= from.x ? -1 : 1)
    const nx = -(to.y - from.y) / distance
    const ny = (to.x - from.x) / distance
    const began = Date.now()
    void this.cursor.run("shift(0, 0)")
    this.glide = setInterval(() => {
      const live = this.current ? this.stageOf(this.current) : null
      const t = Math.min(1, (Date.now() - began) / took)
      const eased = 1 - (1 - t) ** 3
      const arc = Math.sin(Math.PI * eased) * bow
      this.pos = { x: from.x + (to.x - from.x) * eased + nx * arc, y: from.y + (to.y - from.y) * eased + ny * arc }
      if (!live || t >= 1) {
        this.stop()
        this.pos = to
      }
      if (live) this.placeCursor(this.pos, live, t >= 1)
    }, TICK_MS)
    return took
  }

  private placeCursor(at: Point, stage: BrowserBounds, settle = false): void {
    const cursor = this.cursor
    if (!cursor) return
    const scale = this.scale()
    const tip = CURSOR_TIP * scale
    const size = CURSOR_SIZE * scale
    const x = Math.max(0, at.x - tip)
    const y = Math.max(0, at.y - tip)
    this.cursorBounds = {
      x: Math.round(stage.x + x),
      y: Math.round(stage.y + y),
      width: Math.max(1, Math.round(Math.min(size, stage.width - x))),
      height: Math.max(1, Math.round(Math.min(size, stage.height - y))),
    }
    cursor.place(this.cursorBounds)
    if (settle) void cursor.run(`shift(${(at.x - tip - x) / scale}, ${(at.y - tip - y) / scale})`)
  }

  private badge(state: TabState, kind: string | null, text?: string): void {
    if (state !== this.current || !this.cursorOn) return
    clearTimeout(this.badgeOff)
    void this.cursor?.run(`badge(${JSON.stringify(kind)}, ${JSON.stringify(text ?? "")})`)
  }

  private stop(): void {
    clearInterval(this.glide)
    this.glide = undefined
  }
}
