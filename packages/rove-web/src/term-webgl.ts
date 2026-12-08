import type { CanvasAddon } from "@xterm/addon-canvas"
import { WebglAddon } from "@xterm/addon-webgl"
import type { FontWeight, Terminal } from "@xterm/xterm"
import { record } from "./crash-log.ts"
import { prefsStore } from "./prefs.ts"
import { requireChunk } from "./version-reload.ts"

type RenderServiceInternals = {
  readonly _isPaused?: boolean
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

export interface TerminalRenderer {
  suspend(): void
  resume(): void
  dispose(): void
}

export function loadTerminalRenderer(term: Terminal, refit: () => void): TerminalRenderer {
  let webgl: WebglAddon | null = null
  let canvas: CanvasAddon | null = null
  let loadingCanvas = false
  let disposed = false
  const fallback = () => {
    if (disposed || canvas || loadingCanvas) return
    loadingCanvas = true
    void requireChunk(import("@xterm/addon-canvas")).then(
      ({ CanvasAddon }) => {
        loadingCanvas = false
        if (disposed || canvas) return
        try {
          const addon = new CanvasAddon()
          const dispose = addon.dispose.bind(addon)
          const core = (term as unknown as { _core?: { _store?: { _isDisposed?: boolean } } })._core
          addon.dispose = () => {
            if (!core?._store?._isDisposed) dispose()
          }
          term.loadAddon(addon)
          canvas = addon
          const layer = term.element?.querySelector("canvas.xterm-text-layer")
          if (layer) watch(layer)
        } catch (err) {
          record("webgl", "canvas renderer failed, DOM renderer", String(err))
          return
        }
        queueMicrotask(() => {
          if (!disposed) refit()
        })
      },
      (err) => {
        loadingCanvas = false
        record("webgl", "canvas renderer failed, DOM renderer", String(err))
      },
    )
  }
  const renderService = () =>
    (term as unknown as { _core?: { _renderService?: RenderServiceInternals } })._core?._renderService
  const observers: ResizeObserver[] = []
  function watch(target: Element): ResizeObserver {
    const observer = new ResizeObserver(([entry]) => {
      const renderer = renderService()
      if (!renderer) return
      const lies = boxLies(entry)
      if (lies) renderer.handleCharSizeChanged?.()
      if (webgl && !renderer._isPaused) renderer._renderRows?.(0, term.rows - 1)
      else if (lies) term.refresh(0, term.rows - 1)
    })
    observers.push(observer)
    try {
      observer.observe(target, { box: "device-pixel-content-box" })
    } catch {}
    return observer
  }
  let glObserver: ResizeObserver | null = null
  let glCanvas: HTMLCanvasElement | null = null
  let moving = 0
  const move = () => {
    if (moving) return
    moving = requestAnimationFrame(() => {
      moving = 0
      term.options.fontWeight = weightNow()
    })
  }
  const freshAtlas = () => {
    turnAtlas()
    move()
  }
  const RETRY_MS = [300, 1000, 3000]
  let parked = false
  let retrying = 0
  const webglAlive = () => {
    const gl = document.createElement("canvas").getContext("webgl2")
    const alive = !!gl && !gl.isContextLost()
    gl?.getExtension("WEBGL_lose_context")?.loseContext()
    return alive
  }
  const drop = () => {
    const addon = webgl
    webgl = null
    addon?.dispose()
    glCanvas?.removeEventListener("webglcontextlost", onLost)
    glObserver?.disconnect()
    if (glObserver) observers.splice(observers.indexOf(glObserver), 1)
    glCanvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()
    glObserver = null
    glCanvas = null
  }
  const retry = (attempt: number) => {
    retrying = window.setTimeout(() => {
      retrying = 0
      if (disposed || parked) return
      if (webglAlive()) {
        spelled = typeof term.options.fontWeight === "number"
        record("webgl", "renderer back")
        start()
      } else if (attempt + 1 < RETRY_MS.length) retry(attempt + 1)
      else {
        record("webgl", "gave up, canvas renderer")
        fallback()
      }
    }, RETRY_MS[attempt])
  }
  function onLost(): void {
    if (!webgl) return
    drop()
    retry(0)
  }
  function start(): void {
    try {
      if (softwareGl()) {
        fallback()
        return
      }
      trimCanvasFonts()
      term.options.fontWeight = weightNow()
      const before = new Set(term.element?.querySelectorAll("canvas"))
      const addon = new WebglAddon()
      addon.onRemoveTextureAtlasCanvas(freshAtlas)
      term.loadAddon(addon)
      webgl = addon
      glCanvas =
        [...(term.element?.querySelectorAll("canvas") ?? [])].find(
          (c) => !before.has(c) && !c.classList.contains("xterm-link-layer"),
        ) ?? null
    } catch (err) {
      record("webgl", "failed, canvas renderer", String(err))
      fallback()
    }
    glCanvas?.addEventListener("webglcontextlost", onLost)
    if (glCanvas) glObserver = watch(glCanvas)
  }
  start()
  const redraw = () => {
    const renderer = webgl ?? canvas
    if (!renderer) return
    renderer.clearTextureAtlas()
    term.refresh(0, term.rows - 1)
  }
  document.fonts.addEventListener("loadingdone", redraw)
  let lastWeight = prefsStore.get().prefs.termFontWeight
  const offWeight = prefsStore.subscribe(() => {
    const next = prefsStore.get().prefs.termFontWeight
    if (next === lastWeight) return
    lastWeight = next
    move()
  })
  const el = term.element
  const ours = (e: Event) => e.target instanceof HTMLCanvasElement && e.target.className.startsWith("xterm-")
  let stuck = 0
  const swap = () => {
    stuck = 0
    ;(webgl ?? canvas)?.dispose()
    webgl = null
    canvas = null
    fallback()
  }
  const onLost2d = (e: Event) => {
    if (ours(e)) stuck ||= window.setTimeout(swap, 3000)
  }
  const onRestored2d = (e: Event) => {
    if (!ours(e)) return
    window.clearTimeout(stuck)
    stuck = 0
    redraw()
  }
  el?.addEventListener("contextlost", onLost2d, true)
  el?.addEventListener("contextrestored", onRestored2d, true)
  const onShown = () => {
    if (document.visibilityState === "visible") redraw()
  }
  document.addEventListener("visibilitychange", onShown)
  return {
    suspend() {
      parked = true
      if (webgl) drop()
    },
    resume() {
      if (disposed) return
      if (parked) {
        parked = false
        if (!webgl && !canvas && !retrying) start()
      }
      renderService()?._handleIntersectionChange?.({ isIntersecting: true, intersectionRatio: 1 })
    },
    dispose() {
      disposed = true
      document.fonts.removeEventListener("loadingdone", redraw)
      offWeight()
      document.removeEventListener("visibilitychange", onShown)
      el?.removeEventListener("contextlost", onLost2d, true)
      el?.removeEventListener("contextrestored", onRestored2d, true)
      if (stuck) window.clearTimeout(stuck)
      if (moving) cancelAnimationFrame(moving)
      if (retrying) window.clearTimeout(retrying)
      for (const observer of observers) observer.disconnect()
      drop()
    },
  }
}
