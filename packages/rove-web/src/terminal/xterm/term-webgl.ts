import type { CanvasAddon } from "@xterm/addon-canvas"
import { WebglAddon } from "@xterm/addon-webgl"
import type { FontWeight, IDisposable, Terminal } from "@xterm/xterm"
import { requireChunk } from "../../lib/chunk-load.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { record } from "../../shell/crash-log.ts"

type RenderServiceInternals = {
  readonly _isPaused?: boolean
  readonly _pausedResizeTask?: { flush(): void }
  _renderRows?(start: number, end: number): void
  handleCharSizeChanged?(): void
  _handleIntersectionChange?(entry: { isIntersecting: boolean; intersectionRatio: number }): void
}

function boxLies(entry: ResizeObserverEntry | undefined): boolean {
  const box = entry?.devicePixelContentBoxSize?.[0]
  return !!box && Math.abs(box.inlineSize - entry.contentRect.width * window.devicePixelRatio) > 2
}

let fontsTrimmed = false

function trimCanvasFonts(): void {
  if (fontsTrimmed) return
  fontsTrimmed = true
  const probe = document.createElement("canvas").getContext("2d")
  if (!probe) return
  probe.font = " 12px monospace"
  if (probe.font.startsWith("12px")) return
  const font = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, "font")
  const { get, set } = font ?? {}
  if (!font || !get || !set) return
  Object.defineProperty(CanvasRenderingContext2D.prototype, "font", {
    ...font,
    set(value: string) {
      set.call(this, typeof value === "string" ? value.trim() : value)
    },
  })
}

let software: boolean | undefined

function softwareGl(): boolean {
  if (software !== undefined) return software
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true })
  const info = gl?.getExtension("WEBGL_debug_renderer_info")
  const name = info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ""
  gl?.getExtension("WEBGL_lose_context")?.loseContext()
  software = !gl || /swiftshader|llvmpipe|softpipe|software/i.test(name)
  if (software) record("webgl", "software GL, canvas renderer", name)
  return software
}

let spelled = false
const weightNow = (): FontWeight => {
  const w = prefsStore.get().prefs.termFontWeight
  return spelled ? (`${w}` as FontWeight) : w
}
let turned = 0
function turnAtlas(): void {
  if (turned) return
  spelled = !spelled
  turned = requestAnimationFrame(() => {
    turned = 0
  })
}

function webglAlive(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2")
  const alive = !!gl && !gl.isContextLost()
  gl?.getExtension("WEBGL_lose_context")?.loseContext()
  return alive
}

type CharSize = { readonly width: number; readonly height: number; measure(): void }

function cellMoved(term: Terminal): boolean {
  const size = (term as unknown as { _core?: { _charSizeService?: CharSize } })._core?._charSizeService
  if (!size) return false
  const { width, height } = size
  size.measure()
  return size.width !== width || size.height !== height
}

function renderServiceOf(term: Terminal): RenderServiceInternals | undefined {
  return (term as unknown as { _core?: { _renderService?: RenderServiceInternals } })._core?._renderService
}

const RETRY_MS = [300, 1000, 3000]

export interface TerminalRenderer {
  suspend(): void
  resume(): void
  dispose(): void
}

class TerminalRendererController implements TerminalRenderer {
  private webgl: WebglAddon | null = null
  private canvas: CanvasAddon | null = null
  private loadingCanvas = false
  private disposed = false
  private parked = false
  private readonly observers: ResizeObserver[] = []
  private glObserver: ResizeObserver | null = null
  private glCanvas: HTMLCanvasElement | null = null
  private moving = 0
  private retrying = 0
  private stuck = 0
  private lastWeight = prefsStore.get().prefs.termFontWeight
  private readonly offWeight: () => void
  private readonly resized: IDisposable
  private readonly el: HTMLElement | undefined

  constructor(
    private readonly term: Terminal,
    private readonly refit: () => void,
  ) {
    this.start()
    document.fonts.addEventListener("loadingdone", this.fontCame)
    this.offWeight = prefsStore.subscribe(() => {
      const next = prefsStore.get().prefs.termFontWeight
      if (next === this.lastWeight) return
      this.lastWeight = next
      this.move()
    })
    this.resized = term.onResize(() => renderServiceOf(term)?._pausedResizeTask?.flush())
    this.el = term.element
    this.el?.addEventListener("contextlost", this.onLost2d, true)
    this.el?.addEventListener("contextrestored", this.onRestored2d, true)
    document.addEventListener("visibilitychange", this.onShown)
  }

  private fallback(): void {
    if (this.disposed || this.canvas || this.loadingCanvas) return
    this.loadingCanvas = true
    void requireChunk(import("@xterm/addon-canvas")).then(
      ({ CanvasAddon }) => {
        this.loadingCanvas = false
        if (this.disposed || this.canvas) return
        try {
          const addon = new CanvasAddon()
          const dispose = addon.dispose.bind(addon)
          const core = (this.term as unknown as { _core?: { _store?: { _isDisposed?: boolean } } })._core
          addon.dispose = () => {
            if (!core?._store?._isDisposed) dispose()
          }
          this.term.loadAddon(addon)
          this.canvas = addon
          const layer = this.term.element?.querySelector("canvas.xterm-text-layer")
          if (layer) this.watch(layer)
        } catch (err) {
          record("webgl", "canvas renderer failed, DOM renderer", String(err))
          return
        }
        queueMicrotask(() => {
          if (!this.disposed) this.refit()
        })
      },
      (err) => {
        this.loadingCanvas = false
        record("webgl", "canvas renderer failed, DOM renderer", String(err))
      },
    )
  }

  private watch(target: Element): ResizeObserver {
    const observer = new ResizeObserver(([entry]) => {
      const renderer = renderServiceOf(this.term)
      if (!renderer) return
      const lies = boxLies(entry)
      if (lies) renderer.handleCharSizeChanged?.()
      if (this.webgl && !renderer._isPaused) renderer._renderRows?.(0, this.term.rows - 1)
      else if (lies) this.term.refresh(0, this.term.rows - 1)
    })
    this.observers.push(observer)
    try {
      observer.observe(target, { box: "device-pixel-content-box" })
    } catch {}
    return observer
  }

  private move = (): void => {
    if (this.moving) return
    this.moving = requestAnimationFrame(() => {
      this.moving = 0
      this.term.options.fontWeight = weightNow()
    })
  }

  private freshAtlas = (): void => {
    turnAtlas()
    this.move()
  }

  private drop(): void {
    const addon = this.webgl
    this.webgl = null
    addon?.dispose()
    this.glCanvas?.removeEventListener("webglcontextlost", this.onLost)
    this.glObserver?.disconnect()
    if (this.glObserver) this.observers.splice(this.observers.indexOf(this.glObserver), 1)
    this.glCanvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()
    this.glObserver = null
    this.glCanvas = null
  }

  private retry(attempt: number): void {
    this.retrying = window.setTimeout(() => {
      this.retrying = 0
      if (this.disposed || this.parked) return
      if (webglAlive()) {
        spelled = typeof this.term.options.fontWeight === "number"
        record("webgl", "renderer back")
        this.start()
      } else if (attempt + 1 < RETRY_MS.length) this.retry(attempt + 1)
      else {
        record("webgl", "gave up, canvas renderer")
        this.fallback()
      }
    }, RETRY_MS[attempt])
  }

  private onLost = (): void => {
    if (!this.webgl) return
    this.drop()
    this.retry(0)
  }

  private start(): void {
    try {
      if (softwareGl()) {
        this.fallback()
        return
      }
      trimCanvasFonts()
      this.term.options.fontWeight = weightNow()
      const before = new Set(this.term.element?.querySelectorAll("canvas"))
      const addon = new WebglAddon()
      addon.onRemoveTextureAtlasCanvas(this.freshAtlas)
      this.term.loadAddon(addon)
      this.webgl = addon
      this.glCanvas =
        [...(this.term.element?.querySelectorAll("canvas") ?? [])].find(
          (c) => !before.has(c) && !c.classList.contains("xterm-link-layer"),
        ) ?? null
    } catch (err) {
      record("webgl", "failed, canvas renderer", String(err))
      this.fallback()
    }
    this.glCanvas?.addEventListener("webglcontextlost", this.onLost)
    if (this.glCanvas) this.glObserver = this.watch(this.glCanvas)
  }

  private fontCame = (): void => {
    if (cellMoved(this.term)) this.refit()
    this.redraw()
  }

  private redraw = (): void => {
    const renderer = this.webgl ?? this.canvas
    if (!renderer) return
    renderer.clearTextureAtlas()
    this.term.refresh(0, this.term.rows - 1)
  }

  private ours(e: Event): boolean {
    return e.target instanceof HTMLCanvasElement && e.target.className.startsWith("xterm-")
  }

  private swap = (): void => {
    this.stuck = 0
    ;(this.webgl ?? this.canvas)?.dispose()
    this.webgl = null
    this.canvas = null
    this.fallback()
  }

  private onLost2d = (e: Event): void => {
    if (this.ours(e)) this.stuck ||= window.setTimeout(this.swap, 3000)
  }

  private onRestored2d = (e: Event): void => {
    if (!this.ours(e)) return
    window.clearTimeout(this.stuck)
    this.stuck = 0
    this.redraw()
  }

  private onShown = (): void => {
    if (document.visibilityState === "visible") this.redraw()
  }

  suspend(): void {
    this.parked = true
    if (this.webgl) this.drop()
  }

  resume(): void {
    if (this.disposed) return
    if (this.parked) {
      this.parked = false
      if (!this.webgl && !this.canvas && !this.retrying) this.start()
    }
    renderServiceOf(this.term)?._handleIntersectionChange?.({ isIntersecting: true, intersectionRatio: 1 })
  }

  dispose(): void {
    this.disposed = true
    document.fonts.removeEventListener("loadingdone", this.fontCame)
    this.offWeight()
    this.resized.dispose()
    document.removeEventListener("visibilitychange", this.onShown)
    this.el?.removeEventListener("contextlost", this.onLost2d, true)
    this.el?.removeEventListener("contextrestored", this.onRestored2d, true)
    if (this.stuck) window.clearTimeout(this.stuck)
    if (this.moving) cancelAnimationFrame(this.moving)
    if (this.retrying) window.clearTimeout(this.retrying)
    for (const observer of this.observers) observer.disconnect()
    this.drop()
  }
}

export function loadTerminalRenderer(term: Terminal, refit: () => void): TerminalRenderer {
  return new TerminalRendererController(term, refit)
}
