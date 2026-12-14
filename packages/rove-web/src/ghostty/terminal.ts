import {
  type CursorStyle,
  type TerminalBufferRange,
  type TerminalBufferSnapshot,
  type TerminalTheme,
  type ViewportSnapshot,
  cloneTerminalTheme,
} from "@gespenst/core/headless"
import {
  type DomParts,
  activateBackgroundSurface,
  applyThemeCss,
  bindTerminalDom,
  buildDom,
  positionInputAtCursor,
  sizeCanvasesCss,
  watchDevicePixelRatio,
} from "./dom.ts"
import {
  type TerminalLayout,
  fitTerminalLayout,
  invalidateFontMeasureCache,
  measureTerminalLayout,
  sameRenderMetrics,
} from "./measure.ts"
import {
  type FontFacePayload,
  type GhosttyEventMap,
  type GhosttyFontUpdate,
  type GhosttyGeometry,
  type GhosttyTerminalOptions,
  type MainToWorker,
  type RendererBackend,
  type WorkerToMain,
  sameGeometry,
} from "./protocol.ts"

export type { FontFacePayload, GhosttyEventMap, GhosttyFontUpdate, GhosttyGeometry, GhosttyTerminalOptions }

type PendingEntry = { resolve(v: unknown): void; reject(err: Error): void }

const encoder = new TextEncoder()

function toGeometry(layout: TerminalLayout): GhosttyGeometry {
  return Object.freeze({
    cols: layout.cols,
    rows: layout.rows,
    cellWidthPx: layout.metrics.cellWidth,
    cellHeightPx: layout.metrics.cellHeight,
    widthPx: layout.metrics.width,
    heightPx: layout.metrics.height,
  })
}

export class GhosttyTerminal {
  readonly element: HTMLDivElement
  readonly backend: RendererBackend
  private readonly listeners = new Map<keyof GhosttyEventMap, Set<(payload: never) => void>>()
  private readonly pending = new Map<number, PendingEntry>()
  private readonly fontFaces = new Set<FontFace>()
  private readonly cleanups: Array<() => void> = []
  private readonly resizeObserver: ResizeObserver
  private nextReq = 1
  private layout: TerminalLayout
  private geometryValue: GhosttyGeometry
  private font: {
    family: string
    sizePx: number
    lineHeight: number
    weight: string | number
    boldWeight: string | number
    letterSpacingPx: number
  }
  private disposed = false

  private constructor(
    private readonly dom: DomParts,
    private readonly worker: Worker,
    backend: RendererBackend,
    layout: TerminalLayout,
    font: GhosttyTerminal["font"],
  ) {
    this.element = dom.root
    this.backend = backend
    this.layout = layout
    this.geometryValue = toGeometry(layout)
    this.font = font

    this.applyInputFont()
    const onMsg = (ev: MessageEvent<WorkerToMain>) => this.onWorkerMessage(ev.data)
    const onErr = (ev: ErrorEvent) => this.failAll(new Error(ev.message || "Terminal worker failed"))
    worker.addEventListener("message", onMsg)
    worker.addEventListener("error", onErr)
    this.cleanups.push(() => {
      worker.removeEventListener("message", onMsg)
      worker.removeEventListener("error", onErr)
    })

    this.resizeObserver = new ResizeObserver(() => this.fit())
    this.resizeObserver.observe(dom.root)
    this.cleanups.push(watchDevicePixelRatio(() => this.fit()))
    this.cleanups.push(
      bindTerminalDom(dom, {
        getLayout: () => this.layout,
        onFocus: (focused) => this.post({ type: "focus", focused }),
        onKey: (input) => this.post({ type: "key", input }),
        onText: (text) => this.emit("input", { data: encoder.encode(text), source: "text" }),
        onPaste: (data) => this.paste(data),
        onPointer: (input) => this.post({ type: "pointer", input }),
        onPointerRelease: () => this.emit("selectionChange", undefined),
        onWheel: (input, lines) => this.post({ type: "wheel", input, lines }),
        focus: () => this.focus(),
      }),
    )
  }

  static async create(options: GhosttyTerminalOptions): Promise<GhosttyTerminal> {
    const doc = options.container.ownerDocument ?? document
    const theme = cloneTerminalTheme(options.theme ?? {})
    const font = {
      family: options.fontFamily ?? "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      sizePx: options.fontSizePx ?? 14,
      lineHeight: options.lineHeight ?? 1.25,
      weight: options.fontWeight ?? 400,
      boldWeight: options.fontWeightBold ?? "bold",
      letterSpacingPx: options.letterSpacingPx ?? 0,
    }
    const dom = buildDom(doc, theme)
    options.container.append(dom.root)
    try {
      const fontSpec = `${font.weight} ${font.sizePx}px ${font.family}`
      if (!doc.fonts?.check(fontSpec)) {
        await doc.fonts?.load(fontSpec).catch(() => undefined)
      }
      const layout = measureTerminalLayout(
        dom.root,
        {
          fontFamily: font.family,
          fontSizePx: font.sizePx,
          lineHeight: font.lineHeight,
          fontWeight: font.weight,
          fontWeightBold: font.boldWeight,
          letterSpacingPx: font.letterSpacingPx,
          cols: options.cols,
          rows: options.rows,
        },
        false,
      )
      sizeCanvasesCss(dom, layout)

      const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
      const bgOff = dom.backgrounds.map((c) => c.transferControlToOffscreen())
      const textOff = dom.text.transferControlToOffscreen()

      const ready = await new Promise<{ backend: RendererBackend; surfaceIndex: number }>((resolve, reject) => {
        const cleanup = () => {
          worker.removeEventListener("message", onMsg)
          worker.removeEventListener("error", onErr)
        }
        const onMsg = (ev: MessageEvent<WorkerToMain>) => {
          if (ev.data.type === "ready") {
            cleanup()
            resolve({ backend: ev.data.backend, surfaceIndex: ev.data.surfaceIndex })
          } else if (ev.data.type === "error") {
            cleanup()
            reject(new Error(ev.data.message))
          }
        }
        const onErr = (ev: ErrorEvent) => {
          cleanup()
          reject(new Error(ev.message || "Terminal worker failed to load"))
        }
        worker.addEventListener("message", onMsg)
        worker.addEventListener("error", onErr)
        const initMsg: MainToWorker = {
          type: "init",
          options: {
            backgroundCanvases: bgOff,
            textCanvas: textOff,
            metrics: layout.metrics,
            cols: layout.cols,
            rows: layout.rows,
            scrollbackLines: options.scrollbackLines ?? 10000,
            theme,
            defaultCursorStyle: options.defaultCursorStyle ?? "block",
            defaultCursorBlink: options.defaultCursorBlink ?? false,
            ligatures: options.ligatures ?? true,
            wasm: options.wasm,
            callbacksWasm: options.callbacksWasm,
          },
        }
        try {
          worker.postMessage(initMsg, [...bgOff, textOff])
        } catch (err) {
          cleanup()
          worker.terminate()
          reject(err)
        }
      }).catch((err) => {
        worker.terminate()
        throw err
      })

      activateBackgroundSurface(dom, ready.surfaceIndex)
      return new GhosttyTerminal(dom, worker, ready.backend, layout, font)
    } catch (err) {
      dom.root.remove()
      throw err
    }
  }

  get geometry(): GhosttyGeometry {
    return this.geometryValue
  }

  write(data: Uint8Array | string): void {
    if (this.disposed) return
    const copy = typeof data === "string" ? encoder.encode(data) : new Uint8Array(data)
    const buf = copy.buffer as ArrayBuffer
    this.post({ type: "write", data: buf }, [buf])
  }

  writeAsync(data: Uint8Array | string): Promise<void> {
    const copy = typeof data === "string" ? encoder.encode(data) : new Uint8Array(data)
    const buf = copy.buffer as ArrayBuffer
    return this.request((requestId) => ({ type: "write", data: buf, requestId }), [buf])
  }

  whenEarlierWritesParsed(): Promise<void> {
    return this.request((requestId) => ({ type: "parsed", requestId }))
  }

  focus(): void {
    if (!this.disposed) this.dom.input.focus({ preventScroll: true })
  }

  blur(): void {
    this.dom.input.blur()
  }

  fit(): void {
    if (this.disposed) return
    const next = fitTerminalLayout(this.dom.root, {
      fontFamily: this.font.family,
      fontSizePx: this.font.sizePx,
      lineHeight: this.font.lineHeight,
      fontWeight: this.font.weight,
      fontWeightBold: this.font.boldWeight,
      letterSpacingPx: this.font.letterSpacingPx,
    })
    if (!next) return
    if (
      next.cols === this.layout.cols &&
      next.rows === this.layout.rows &&
      sameRenderMetrics(next.metrics, this.layout.metrics)
    ) {
      return
    }
    this.layout = next
    sizeCanvasesCss(this.dom, next)
    this.post({ type: "resize", cols: next.cols, rows: next.rows, metrics: next.metrics })
    const geom = toGeometry(next)
    if (!sameGeometry(this.geometryValue, geom)) {
      this.geometryValue = geom
      this.emit("resize", geom)
    }
  }

  paste(data: string): void {
    if (!this.disposed) this.post({ type: "paste", data })
  }

  scrollLines(lines: number): void {
    if (!this.disposed) this.post({ type: "scroll", delta: Math.trunc(lines) })
  }

  scrollSmooth(delta: number): void {
    if (!this.disposed) this.post({ type: "scrollSmooth", delta })
  }

  scrollGlide(delta: number): void {
    if (!this.disposed) this.post({ type: "scrollGlide", delta })
  }

  settleSmoothScroll(): void {
    if (!this.disposed) this.post({ type: "scrollSettle" })
  }

  resetSmoothScroll(): void {
    if (!this.disposed) this.post({ type: "scrollReset" })
  }

  scrollToTop(): void {
    if (!this.disposed) this.post({ type: "scroll", delta: "top" })
  }

  scrollToBottom(): void {
    if (!this.disposed) this.post({ type: "scroll", delta: "bottom" })
  }

  selectAll(): void {
    if (this.disposed) return
    this.post({ type: "selectAll" })
    this.emit("selectionChange", undefined)
  }

  clearSelection(): void {
    if (this.disposed) return
    this.post({ type: "clearSelection" })
    this.emit("selectionChange", undefined)
  }

  getSelection(): Promise<string> {
    return this.request((requestId) => ({ type: "getSelection", requestId }))
  }

  readViewport(): Promise<ViewportSnapshot> {
    return this.request((requestId) => ({ type: "viewport", requestId }))
  }

  readBuffer(range?: TerminalBufferRange): Promise<TerminalBufferSnapshot> {
    return this.request((requestId) => ({ type: "buffer", ...(range ? { range } : {}), requestId }))
  }

  async loadFont(face: FontFacePayload): Promise<void> {
    if (this.disposed) return
    const copy = typeof face.source === "string" ? face.source : face.source.slice(0)
    const loaded = await new FontFace(face.family, face.source, face.descriptors).load()
    if (this.disposed) return
    this.element.ownerDocument.fonts.add(loaded)
    this.fontFaces.add(loaded)
    invalidateFontMeasureCache()
    await this.request(
      (requestId) => ({ type: "loadFont", face: { ...face, source: copy }, requestId }),
      typeof copy === "string" ? [] : [copy],
    )
  }

  async setFont(update: GhosttyFontUpdate): Promise<GhosttyGeometry> {
    if (this.disposed) return this.geometryValue
    this.font = { ...this.font, ...update }
    this.applyInputFont()
    const fontSpec = `${this.font.weight} ${this.font.sizePx}px ${this.font.family}`
    if (!this.element.ownerDocument.fonts?.check(fontSpec)) {
      await this.element.ownerDocument.fonts?.load(fontSpec).catch(() => undefined)
    }
    this.fit()
    return this.geometryValue
  }

  async setTheme(theme: TerminalTheme): Promise<void> {
    if (this.disposed) return
    const next = cloneTerminalTheme(theme)
    applyThemeCss(this.dom.root, next)
    await this.request((requestId) => ({ type: "theme", theme: next, requestId }))
  }

  setLigatures(on: boolean): void {
    if (!this.disposed) this.post({ type: "ligatures", on })
  }

  repaint(): void {
    if (!this.disposed) this.post({ type: "repaint" })
  }

  setScrollbackLines(lines: number): void {
    if (!this.disposed) this.post({ type: "scrollback", lines: Math.max(0, Math.min(4294967295, Math.floor(lines))) })
  }

  setDefaultCursor(style: CursorStyle, blink: boolean): void {
    if (!this.disposed) this.post({ type: "defaultCursor", style, blink })
  }

  on<K extends keyof GhosttyEventMap>(event: K, listener: (payload: GhosttyEventMap[K]) => void): { dispose(): void } {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as (payload: never) => void)
    return { dispose: () => void set?.delete(listener as (payload: never) => void) }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.resizeObserver.disconnect()
    for (const face of this.fontFaces) this.element.ownerDocument.fonts.delete(face)
    this.fontFaces.clear()
    for (const fn of this.cleanups.splice(0)) fn()
    this.post({ type: "dispose" })
    this.worker.terminate()
    this.failAll(new Error("Terminal disposed"))
    this.listeners.clear()
    this.dom.root.remove()
  }

  private applyInputFont(): void {
    this.dom.input.style.fontFamily = this.font.family
    this.dom.input.style.fontSize = `${this.font.sizePx}px`
    this.dom.input.style.lineHeight = `${this.font.sizePx * this.font.lineHeight}px`
    this.dom.input.style.fontWeight = String(this.font.weight)
  }

  private onWorkerMessage(msg: WorkerToMain): void {
    if (this.disposed) return
    switch (msg.type) {
      case "input":
        this.emit("input", { data: new Uint8Array(msg.data), source: msg.source })
        return
      case "rendered":
        positionInputAtCursor(this.dom.input, msg.state, this.layout)
        this.emit("viewportChange", { revision: msg.state.revision, state: msg.state })
        return
      case "clipboardWrite":
        this.emit("clipboardWrite", msg.request)
        break
      case "image":
        this.emit("image", msg.event)
        return
      case "selection":
        this.resolveReq(msg.requestId, msg.value)
        return
      case "viewport":
        this.resolveReq(msg.requestId, msg.value)
        return
      case "buffer":
        this.resolveReq(msg.requestId, msg.value)
        return
      case "written":
      case "fontLoaded":
      case "themed":
        this.resolveReq(msg.requestId, undefined)
        return
      case "surfaceChange":
        activateBackgroundSurface(this.dom, msg.surfaceIndex)
        return
      case "error": {
        const err = new Error(msg.message)
        if (msg.requestId !== undefined) this.rejectReq(msg.requestId, err)
        else this.emit("error", err)
        return
      }
    }
  }

  private emit<K extends keyof GhosttyEventMap>(event: K, payload: GhosttyEventMap[K]): void {
    const set = this.listeners.get(event)
    if (!set) return
    for (const fn of [...set]) (fn as (p: GhosttyEventMap[K]) => void)(payload)
  }

  private post(msg: MainToWorker, transfer?: Transferable[]): void {
    this.worker.postMessage(msg, transfer ?? [])
  }

  private request<T>(build: (requestId: number) => MainToWorker, transfer?: Transferable[]): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("Terminal disposed"))
    const id = this.nextReq++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject })
      this.post(build(id), transfer)
    })
  }

  private resolveReq(id: number, value: unknown): void {
    const p = this.pending.get(id)
    this.pending.delete(id)
    p?.resolve(value)
  }

  private rejectReq(id: number, err: Error): void {
    const p = this.pending.get(id)
    this.pending.delete(id)
    p?.reject(err)
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
  }
}

export function createGhosttyTerminal(options: GhosttyTerminalOptions): Promise<GhosttyTerminal> {
  return GhosttyTerminal.create(options)
}
