import { existsSync } from "node:fs"
import { join } from "node:path"
import type { BrowserWindow } from "electron"
import { type ManagedSurface, attachManagedSurface, typeInto } from "./ghostty-attach"
import { GhosttyBridgeWs } from "./ghostty-bridge-ws"
import { GhosttyFramePresenter } from "./ghostty-frame-presenter"
import { dispatchNativeGhosttyEvent } from "./ghostty-native-events"
import {
  type GhosttyAddon,
  type NativeTerminalAppearance,
  type NativeTerminalCreateOpts,
  type NativeTerminalEvent,
  type NativeTerminalKeyEvent,
  streamKeyOf,
} from "./ghostty-types"
import { PtyDirectClient } from "./pty-direct-client"

export type {
  NativeTerminalAppearance,
  NativeTerminalCreateOpts,
  NativeTerminalEvent,
  NativeTerminalKeyEvent,
} from "./ghostty-types"

const MAX_SURFACES = 16

function lookJson(a: NativeTerminalAppearance): string {
  const { palette = [], cursor, selection, cursorStyle, cursorBlink } = a
  return JSON.stringify({ palette, cursor, selection, cursorStyle, cursorBlink })
}

function appearanceKeyOf(a: NativeTerminalAppearance, look: string): string {
  return `${a.dark ? 1 : 0}|${a.foreground}|${a.background}|${a.fontFamily ?? ""}|${a.fontSize}|${a.scrollback}|${look}`
}

export class GhosttyManager {
  private addon: GhosttyAddon | null = null
  private availableCache: boolean | null = null
  private loadAttempted = false
  private window: BrowserWindow | null = null
  private readonly directPty = new PtyDirectClient()
  private readonly presenter: GhosttyFramePresenter
  private readonly bridgeWs: GhosttyBridgeWs
  private readonly surfaces = new Map<string, ManagedSurface>()
  private readonly bridgeByStream = new Map<string, Set<string>>()
  private benchBytesFed = 0
  private benchDirectCount = 0
  private lostTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly log: (message: string) => void,
    private readonly nativeDir: string,
  ) {
    this.presenter = new GhosttyFramePresenter(log)
    this.bridgeWs = new GhosttyBridgeWs({
      onData: (stream, dataBase64) => this.handleBridgeData(stream, dataBase64),
      onReset: (stream, replayBase64) => this.handleBridgeReset(stream, replayBase64),
      onExit: (stream, code) => this.handleBridgeExit(stream, code),
      onClose: () => this.handleBridgeClosed(),
    })
  }

  isAvailable(): boolean {
    if (this.availableCache !== null) return this.availableCache
    if (process.platform !== "darwin") {
      this.availableCache = false
      return false
    }
    this.availableCache =
      existsSync(join(this.nativeDir, "rove-ghostty.node")) &&
      existsSync(join(this.nativeDir, "libRoveGhosttyHost.dylib"))
    return this.availableCache
  }

  preloadArgs(): string[] {
    const available = this.isAvailable()
    const force = process.env.ROVE_DESKTOP_GHOSTTY === "1" && available
    return [`--rove-term-available=${available ? "1" : "0"}`, `--rove-term-force=${force ? "1" : "0"}`]
  }

  prewarm(): void {
    if (!this.isAvailable()) return
    this.ensureLoaded()
    this.directPty.prewarm()
  }

  private ensureLoaded(): GhosttyAddon | null {
    if (this.addon) return this.addon
    if (this.loadAttempted || !this.isAvailable()) return null
    this.loadAttempted = true
    const addonPath = join(this.nativeDir, "rove-ghostty.node")
    const dylibPath = join(this.nativeDir, "libRoveGhosttyHost.dylib")
    try {
      const mod = require(addonPath) as GhosttyAddon
      mod.load(dylibPath)
      mod.setEventCallback((json) => this.handleNativeEvent(json))
      mod.setFrameCallback((id, ioSurface, width, height) => {
        const s = this.surfaces.get(id)
        if (!s || s.destroyed || !s.visible) {
          this.addon?.releaseIOSurface(ioSurface)
          return
        }
        this.presenter.push(id, ioSurface, width, height, this.addon, this.window)
      })
      this.addon = mod
      this.log(`ghostty sharedTexture addon loaded from ${this.nativeDir}`)
      return mod
    } catch (err) {
      this.log(`ghostty native load failed: ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }

  setWindow(win: BrowserWindow | null, bridgeUrl: string | null): void {
    if (this.window !== win) this.destroyAllSurfaces()
    this.window = win
    this.bridgeWs.setBridgeUrl(win ? bridgeUrl : null)
  }

  private handleBridgeData(stream: string, b64: string): void {
    const ids = this.bridgeByStream.get(stream)
    if (!ids || ids.size === 0) return
    let decoded: Buffer | null = null
    for (const id of ids) {
      const s = this.surfaces.get(id)
      if (!s || s.destroyed || s.transport !== "bridge") continue
      if (s.held) s.held.push({ data: b64 })
      else if (s.live && this.addon) {
        decoded ??= Buffer.from(b64, "base64")
        this.benchBytesFed += decoded.length
        this.addon.feed(s.id, decoded, false)
      }
    }
  }

  private handleBridgeReset(stream: string, replayBase64: string): void {
    const ids = this.bridgeByStream.get(stream)
    if (!ids || ids.size === 0 || !this.addon) return
    const buf = Buffer.from(replayBase64, "base64")
    for (const id of ids) {
      const s = this.surfaces.get(id)
      if (!s || s.destroyed || s.transport !== "bridge" || !s.live) continue
      this.benchBytesFed += buf.length
      this.addon.feed(s.id, buf, true)
    }
  }

  private handleBridgeExit(stream: string, code: number | null): void {
    const ids = this.bridgeByStream.get(stream)
    if (!ids || ids.size === 0) return
    for (const id of ids) {
      const s = this.surfaces.get(id)
      if (!s || s.destroyed || s.transport !== "bridge") continue
      s.live = false
      s.generation++
      this.emitToRenderer({ id: s.id, action: "exit", code })
    }
  }

  private handleBridgeClosed(): void {
    for (const s of this.surfaces.values()) if (s.transport === "bridge") s.live = false
    this.reattachLost()
  }

  private reattachLost(): void {
    if (this.lostTimer) return
    this.lostTimer = setTimeout(() => {
      this.lostTimer = null
      const down = [...this.surfaces.values()].filter((s) => !s.destroyed && s.attached && !s.live)
      if (down.length === 0 || !this.window) return
      void this.bridgeWs.ensureConnected().then((up) => {
        if (!up) return this.reattachLost()
        for (const s of down) void this.attachSurface(s)
      })
    }, 1000)
  }

  private handleNativeEvent(json: string): void {
    dispatchNativeGhosttyEvent(json, {
      isSurfaceLive: (id) => {
        const s = this.surfaces.get(id)
        return Boolean(s && !s.destroyed && (s.live || s.kept))
      },
      onInput: (id, text) => {
        const s = this.surfaces.get(id)
        if (s && !s.destroyed) this.sendPtyInput(s, text)
      },
      onSize: (id, cols, rows) => {
        const s = this.surfaces.get(id)
        if (!s || s.destroyed) return
        const changed = s.cols !== cols || s.rows !== rows
        s.cols = cols
        s.rows = rows
        this.emitToRenderer({ id, action: "size", cols: s.cols, rows: s.rows })
        if (!s.attached && s.cols >= 10 && s.rows >= 4) void this.attachSurface(s)
        else if (changed && s.live && s.cols >= 10 && s.rows >= 4) this.sendPtyResize(s, s.cols, s.rows)
      },
      emit: (event) => {
        const s = this.surfaces.get(event.id)
        if (s && !s.destroyed) this.emitToRenderer(event)
      },
    })
  }

  private sendPtyInput(s: ManagedSurface, data: string): void {
    if (s.transport === "direct" || s.kept) typeInto(this.directPty, s, data)
    else if (s.transport === "bridge" && this.bridgeWs.isOpen()) {
      void this.bridgeWs.request("term.input", { stream: s.stream, data }).catch(() => {})
    }
  }

  private sendPtyResize(s: ManagedSurface, cols: number, rows: number): void {
    if (s.transport === "direct") this.directPty.resize(s.stream, cols, rows)
    else if (s.transport === "bridge" && this.bridgeWs.isOpen()) {
      void this.bridgeWs.request("term.resize", { stream: s.stream, cols, rows }).catch(() => {})
    }
  }

  private detachTransport(s: ManagedSurface): void {
    if (s.directHandle) {
      s.directHandle.close()
      s.directHandle = null
    }
    if (s.transport === "bridge") {
      const set = this.bridgeByStream.get(s.stream)
      if (set) {
        set.delete(s.id)
        if (set.size === 0) {
          this.bridgeByStream.delete(s.stream)
          if (this.bridgeWs.isOpen()) void this.bridgeWs.request("term.detach", { stream: s.stream }).catch(() => {})
        }
      }
    }
    s.transport = "none"
    s.live = false
  }

  private async attachSurface(s: ManagedSurface): Promise<void> {
    if (!this.addon) return
    await attachManagedSurface(
      {
        addon: this.addon,
        directPty: this.directPty,
        bridgeWs: this.bridgeWs,
        bridgeByStream: this.bridgeByStream,
        feedBytes: (id, buf, isReplay) => {
          this.benchBytesFed += buf.length
          this.addon?.feed(id, buf, isReplay)
        },
        emit: (event) => this.emitToRenderer(event),
        markDirectAttached: () => {
          this.benchDirectCount++
        },
        log: this.log,
        onDirectLost: () => this.reattachLost(),
      },
      s,
      (surface) => this.detachTransport(surface),
    )
  }

  private emitToRenderer(event: NativeTerminalEvent): void {
    if (!this.window || this.window.isDestroyed()) return
    this.window.webContents.send("rove-term:event", event)
  }

  private evictHiddenIfOverCap(): void {
    while (this.surfaces.size >= MAX_SURFACES) {
      let oldest: ManagedSurface | null = null
      for (const s of this.surfaces.values()) {
        if (s.visible || s.destroyed) continue
        if (!oldest || (s.lastHiddenAt ?? 0) < (oldest.lastHiddenAt ?? 0)) oldest = s
      }
      if (!oldest) break
      this.destroy(oldest.id)
    }
  }

  create(opts: NativeTerminalCreateOpts): boolean {
    const addon = this.ensureLoaded()
    if (!addon || !this.window || this.window.isDestroyed()) return false
    if (this.surfaces.has(opts.id)) this.destroy(opts.id)
    this.evictHiddenIfOverCap()
    const look = lookJson(opts.appearance)
    const s: ManagedSurface = {
      id: opts.id,
      taskId: opts.taskId,
      tabId: opts.tabId,
      leafId: opts.leafId,
      stream: streamKeyOf(opts.taskId, opts.tabId, opts.leafId),
      cols: 0,
      rows: 0,
      scale: Math.max(1, opts.scale || 2),
      transport: "none",
      directHandle: null,
      attached: false,
      live: false,
      visible: true,
      lastHiddenAt: null,
      lastAppearanceKey: appearanceKeyOf(opts.appearance, look),
      generation: 0,
      held: null,
      kept: null,
      destroyed: false,
    }
    this.surfaces.set(opts.id, s)
    this.presenter.register(opts.id)
    const ok = addon.create(
      opts.id,
      Math.max(16, opts.width),
      Math.max(16, opts.height),
      s.scale,
      opts.appearance.dark,
      opts.appearance.foreground,
      opts.appearance.background,
      opts.appearance.fontFamily ?? "",
      opts.appearance.fontSize,
      opts.appearance.scrollback,
      look,
    )
    if (!ok) {
      this.destroy(opts.id)
      return false
    }
    if (opts.focus === false) addon.setFocus(opts.id, false)
    return true
  }

  resize(id: string, width: number, height: number, scale: number): void {
    const s = this.surfaces.get(id)
    if (!s || s.destroyed || !this.addon) return
    s.scale = Math.max(1, scale || s.scale)
    this.addon.resize(id, Math.max(16, width), Math.max(16, height), s.scale)
  }

  setAppearance(id: string, appearance: NativeTerminalAppearance): void {
    const s = this.surfaces.get(id)
    if (!s || s.destroyed || !this.addon) return
    const look = lookJson(appearance)
    const nextKey = appearanceKeyOf(appearance, look)
    if (nextKey === s.lastAppearanceKey) return
    s.lastAppearanceKey = nextKey
    this.addon.setAppearance(
      id,
      appearance.dark,
      appearance.foreground,
      appearance.background,
      appearance.fontFamily ?? "",
      appearance.fontSize,
      appearance.scrollback,
      look,
    )
  }

  setFocus(id: string, focused: boolean): void {
    const s = this.surfaces.get(id)
    if (!s) return
    this.addon?.setFocus(id, focused)
    if (focused && s.live && s.cols >= 10 && s.rows >= 4) this.sendPtyResize(s, s.cols, s.rows)
  }

  setVisible(id: string, visible: boolean): void {
    const s = this.surfaces.get(id)
    if (!s || s.destroyed) return
    if (s.visible === visible) return
    s.visible = visible
    s.lastHiddenAt = visible ? null : Date.now()
    this.addon?.setVisible(id, visible)
  }

  sendKey(id: string, ev: NativeTerminalKeyEvent): boolean {
    if (!this.surfaces.has(id) || !this.addon) return false
    return this.addon.sendKey(
      id,
      ev.action,
      ev.keycode,
      ev.mods,
      ev.consumedMods,
      ev.text ?? null,
      ev.unshiftedCodepoint,
      ev.composing,
    )
  }

  sendText(id: string, text: string): void {
    if (this.surfaces.has(id)) this.addon?.sendText(id, text)
  }

  sendPreedit(id: string, text: string | null): void {
    if (this.surfaces.has(id)) this.addon?.sendPreedit(id, text)
  }

  sendPaste(id: string, text: string): void {
    if (this.surfaces.has(id)) this.addon?.sendPaste(id, text)
  }

  mousePos(id: string, x: number, y: number, mods: number): void {
    if (this.surfaces.has(id)) this.addon?.mousePos(id, x, y, mods)
  }

  mouseButton(id: string, pressed: boolean, button: number, mods: number): boolean {
    if (!this.surfaces.has(id) || !this.addon) return false
    return this.addon.mouseButton(id, pressed, button, mods)
  }

  mouseScroll(id: string, dx: number, dy: number, precision: boolean, momentum = 0): void {
    if (this.surfaces.has(id)) this.addon?.mouseScroll(id, dx, dy, precision, momentum)
  }

  performAction(id: string, name: string): boolean {
    if (!this.surfaces.has(id) || !this.addon) return false
    return this.addon.action(id, name)
  }

  input(id: string, data: string): void {
    const s = this.surfaces.get(id)
    if (!s || s.destroyed || !(s.live || s.kept)) return
    this.sendPtyInput(s, data)
  }

  reattach(id: string): void {
    const s = this.surfaces.get(id)
    if (!s || s.destroyed) return
    void this.attachSurface(s)
  }

  getSelection(id: string): string {
    return this.surfaces.has(id) && this.addon ? this.addon.getSelection(id) : ""
  }

  hasSelection(id: string): boolean {
    return this.surfaces.has(id) && this.addon ? this.addon.hasSelection(id) : false
  }

  getImePoint(id: string): { x: number; y: number; width: number; height: number } {
    if (!this.surfaces.has(id) || !this.addon) return { x: 0, y: 0, width: 0, height: 0 }
    try {
      return JSON.parse(this.addon.getImePoint(id)) as { x: number; y: number; width: number; height: number }
    } catch {
      return { x: 0, y: 0, width: 0, height: 0 }
    }
  }

  destroy(id: string): void {
    const s = this.surfaces.get(id)
    if (!s) return
    s.destroyed = true
    s.generation++
    this.surfaces.delete(id)
    this.presenter.unregister(id, this.addon)
    this.detachTransport(s)
    this.addon?.destroy(id)
  }

  listSurfaces(): Array<{ id: string; stream: string; cols: number; rows: number; live: boolean; transport: string }> {
    return [...this.surfaces.values()].map((s) => ({
      id: s.id,
      stream: s.stream,
      cols: s.cols,
      rows: s.rows,
      live: s.live,
      transport: s.transport,
    }))
  }

  readViewport(id: string): string {
    return this.addon?.readViewport(id) ?? ""
  }

  benchStats(): { bytesFed: number; directAttachments: number } {
    return { bytesFed: this.benchBytesFed, directAttachments: this.benchDirectCount }
  }

  benchResetStats(): void {
    this.benchBytesFed = 0
  }

  private destroyAllSurfaces(): void {
    for (const id of [...this.surfaces.keys()]) this.destroy(id)
  }

  dispose(): void {
    if (this.lostTimer) clearTimeout(this.lostTimer)
    this.destroyAllSurfaces()
    this.directPty.dispose()
    this.bridgeWs.dispose()
    this.addon?.setEventCallback(null)
    this.addon?.setFrameCallback(null)
    this.window = null
  }
}
