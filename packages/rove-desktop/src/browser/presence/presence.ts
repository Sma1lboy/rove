import * as electron from "electron"
import type { BrowserActionKind, BrowserBounds } from "../browser-protocol"
import type { ManagedTab } from "../browser-tab"
import type { Box, PointKind } from "../page-target"
import type { BrowserViewHost } from "../view-host"
import type { Overlay, OverlayFactory } from "./overlay"
import { Pointer } from "./pointer"
import { DEFAULT_LOOK, type PresenceLook } from "./presence-look"
import { CURSOR_PAGE, HUD_HEIGHT, HUD_PAD, HUD_PAGE } from "./presence-pages"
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
const KEY_MS = 260
const RUSH_PRESS_MS = 50
const RUSH_GAP_MS = 300
const HUD_GAP = 16
const HUD_EXIT_MS = 120
const HUD_TALL = 100
const DODGE = 56
const CHIP = { width: 132, height: 26 }
const CLEAR = 8

type Slot = { readonly side: "top" | "bottom"; readonly lean: -1 | 0 | 1; readonly lift: number }
const REST: Slot = { side: "bottom", lean: 0, lift: 0 }
const sameSlot = (a: Slot, b: Slot) => a.side === b.side && a.lean === b.lean && a.lift === b.lift

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class BrowserPresence {
  private look: PresenceLook = DEFAULT_LOOK
  private readonly states = new Map<string, TabState>()
  private cursor: Overlay | null = null
  private hud: Overlay | null = null
  private current: TabState | null = null
  private shown: Shown | null = null
  private hudBounds: BrowserBounds | null = null
  private snap = false
  private raised = false
  private slot: Slot = REST
  private drawn: Slot = REST
  private wake: ReturnType<typeof setTimeout> | undefined
  private soon: ReturnType<typeof setTimeout> | undefined
  private hudExit: ReturnType<typeof setTimeout> | undefined
  private hudSeq = 0
  private pointedAt = 0
  private readonly pointer = new Pointer(
    () => this.cursor,
    () => this.scale(),
    () => this.still(),
    () => (this.current ? this.stageOf(this.current) : null),
  )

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
      if (kind === "scroll") this.badge(state, kind)
    } else {
      if (kind === "nav") this.badge(state, null)
      this.later()
    }
  }

  async point(
    tab: ManagedTab,
    at: Point | null,
    kind: PointKind,
    name: string,
    around: readonly Box[] = [],
  ): Promise<void> {
    if (!this.create) return
    try {
      const state = this.stateOf(tab)
      const stage = this.stageOf(state)
      if (!stage || tab.owner !== "agent") return
      const rush = Date.now() - this.pointedAt < RUSH_GAP_MS
      if (kind === "key") {
        if (state !== this.current || !this.pointer.on) return
        this.badge(state, name ? kind : null, KEY_NAME[name] ?? name.slice(0, 6))
        if (name && !this.still()) await pause(KEY_MS)
        return
      }
      pointLabel(state, kind, name, this.look.labels)
      const zoom = tab.view.webContents.getZoomFactor()
      state.around = around.map((box) => box.map((n) => n * zoom) as unknown as Box)
      state.at = at && { x: clamp(at.x * zoom, 0, stage.width), y: clamp(at.y * zoom, 0, stage.height) }
      this.dodge(state, stage)
      if (!state.at) this.badge(state, null)
      this.refresh()
      if (!state.at || this.current !== state || !this.cursor?.ready()) return
      const took = this.pointer.moveTo(state.at, rush)
      if (took > 0) await pause(took)
      this.pointedAt = Date.now()
      if (this.current !== state) return
      if (kind !== "move") this.badge(state, BADGE[kind] ?? null)
      if (!PRESSES.has(kind)) return
      this.pointer.run("press()")
      if (!this.still()) await pause(rush ? RUSH_PRESS_MS : PRESS_MS)
      this.pointedAt = Date.now()
    } catch {}
  }

  seen(tab: ManagedTab, here: boolean, around: readonly Box[]): void {
    const state = this.states.get(tab.id)
    const stage = state ? this.stageOf(state) : null
    if (!state || !stage) return
    const zoom = tab.view.webContents.getZoomFactor()
    const slot = this.slot
    state.around = around.map((box) => box.map((n) => n * zoom) as unknown as Box)
    const lost = !here && !!state.at
    if (lost) this.lose(state)
    if (state === this.current) this.dodge(state, stage, this.shown?.small)
    if (lost || !sameSlot(slot, this.slot)) this.refresh()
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
      if (state === this.current && this.pointer.on) this.pointer.run("fail()")
    }
    if (state === this.current) this.pointer.dropBadge(BADGE_MS)
    this.later()
  }

  changed(tab: ManagedTab): void {
    if (!this.create) return
    const state = this.stateOf(tab)
    state.touchedAt = Date.now()
    state.error = undefined
    if (tab.owner === "human") {
      state.busy = state.open = false
      state.later = undefined
      state.saidAt = 0
      this.lose(state)
    }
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
    for (const overlay of [this.cursor, this.hud]) {
      if (!overlay) continue
      try {
        this.host.window?.contentView.removeChildView(overlay.view)
      } catch {}
      overlay.close()
    }
    this.cursor = this.hud = this.current = this.shown = null
    this.pointer.reset()
    this.raised = false
  }

  info(): PresenceInfo {
    return {
      tab: this.current?.tab.id ?? null,
      hud: this.shown,
      hudBounds: this.shown ? this.hudBounds : null,
      side: this.drawn.side,
      lean: this.drawn.lean,
      cursor: this.pointer.on,
      cursorBounds: this.pointer.on ? this.pointer.bounds : null,
    }
  }

  async capture(): Promise<{ cursor: Buffer | null; hud: Buffer | null }> {
    return {
      cursor: this.pointer.on && this.cursor ? await this.cursor.capture() : null,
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
    this.lose(state)
    if (state.kind !== "nav") {
      state.saidAt = 0
      state.open = false
    }
    this.refresh()
  }

  private lose(state: TabState): void {
    state.at = null
    if (state !== this.current) return
    this.pointer.run("calm()")
    this.snap = true
  }

  private dodge(state: TabState, stage: BrowserBounds, small = false): void {
    const scale = this.scale()
    const gap = HUD_GAP * scale
    const wide = small ? CHIP.width : Math.max((this.hudBounds?.width ?? 0) / scale - 2 * HUD_PAD, 240)
    const w = Math.min(wide * scale, stage.width - 2 * gap)
    const h = (small ? CHIP.height : HUD_HEIGHT) * scale
    const near = small || !state.at ? null : state.at
    const reach = DODGE * scale
    const clear = ({ side, lean, lift }: Slot) => {
      const x = lean === 0 ? (stage.width - w) / 2 : lean > 0 ? stage.width - gap - w : gap
      const y = side === "top" ? gap : stage.height - gap - h - lift
      if (y < gap || lift < 0) return false
      const hit = (box: Box, by: number) =>
        box[0] < x + w + by && box[2] > x - by && box[1] < y + h + by && box[3] > y - by
      if (near && hit([near.x, near.y, near.x, near.y], reach)) return false
      return !state.around.some((box) => hit(box, CLEAR * scale))
    }
    const low = state.around.filter((box) => box[3] > stage.height - gap - h - CLEAR * scale).map((box) => box[1])
    const lift = low.length ? Math.round(stage.height - gap - Math.min(...low) + CLEAR * scale) : -1
    const top: Slot = { side: "top", lean: 0, lift: 0 }
    const options: Slot[] = small
      ? [REST, { side: "bottom", lean: 1, lift: 0 }, { side: "bottom", lean: -1, lift: 0 }, top]
      : [REST, top, { side: "bottom", lean: 0, lift }]
    const pick = stage.height >= (gap + h + reach) * 3 ? options.find(clear) : undefined
    this.slot = pick ?? REST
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
    } else if (name === "all") {
      state.fullAt = state.tab.handoffAt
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
      this.pointer.show(null, null)
      return
    }
    const cut = !!this.current && this.current !== state
    this.current = state
    const shown = shownFor(state, this.look.labels, now)
    if (shown?.small) this.dodge(state, stage, true)
    this.showHud(shown, stage, cut)
    const pointer = shown && shown.phase !== "ask" && !shown.small ? state.at : null
    this.pointer.show(pointer, stage, cut || this.snap)
    this.snap = false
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
    const tall = Math.max(60, Math.floor(stage.height / scale) - 140)
    const seq = ++this.hudSeq
    const place = (width: number, height = HUD_HEIGHT + 2 * HUD_PAD) => {
      const w = Math.round(Math.min(width, max + 2 * HUD_PAD) * scale)
      const h = Math.round(height * scale)
      const inset = (HUD_GAP - HUD_PAD) * scale
      const { side, lean, lift } = this.drawn
      const left = lean === 0 ? (stage.width - w) / 2 : lean > 0 ? stage.width - w - inset : inset
      this.hudBounds = {
        x: Math.round(stage.x + left),
        y: Math.round(side === "top" ? stage.y + inset : stage.y + stage.height - h - inset - lift),
        width: w,
        height: h,
      }
      hud.place(this.hudBounds)
      hud.show(true)
    }
    const flip = !!was && !sameSlot(this.drawn, this.slot)
    const same = !flip && was && JSON.stringify(was) === JSON.stringify(shown)
    if (same && this.hudBounds) {
      place(this.hudBounds.width / scale, this.hudBounds.height / scale)
      return
    }
    const before = !flip && this.hudBounds && was ? this.hudBounds.width / scale : 0
    const live = () => seq === this.hudSeq && !!this.shown
    const draw = () => {
      if (!live()) return
      this.drawn = this.slot
      void hud.run(`render(${JSON.stringify({ ...this.shown, max, tall, side: this.slot.side })})`).then((size) => {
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

  private badge(state: TabState, kind: string | null, text?: string): void {
    if (state === this.current) this.pointer.badge(kind, text)
  }
}
