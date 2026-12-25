import {
  type CoreRuntime,
  type CoreTerminal,
  type RenderRow,
  type TerminalBufferState,
  createCoreRuntime,
  resolveTerminalTheme,
} from "@gespenst/core/headless"
import { type CellGeometry, type GhosttyExt, extendGhostty } from "./ghostty-ext.ts"
import { ImageFilter, type PixelSource } from "./images.ts"
import type { MainToWorker, WorkerToMain } from "./protocol.ts"
import { GhosttyRenderer } from "./renderer.ts"
import { selectFromCellMiddle } from "./selection-point.ts"
import { SmoothScrollController, edgeRowSpec } from "./smooth-scroll.ts"
import { SyncOutputGate } from "./sync-gate.ts"

interface WorkerScopeLike {
  postMessage(message: WorkerToMain, transfer?: Transferable[]): void
  requestAnimationFrame?(cb: FrameRequestCallback): number
  readonly fonts?: Pick<FontFaceSet, "add" | "delete">
  onmessage: ((event: MessageEvent<MainToWorker>) => void) | null
}

const scope = self as unknown as WorkerScopeLike

let runtime: CoreRuntime | null = null
let terminal: CoreTerminal | null = null
let renderer: GhosttyRenderer | null = null
let ext: GhosttyExt | null = null
let geometry: CellGeometry = { cols: 80, rows: 24, cellWidth: 9, cellHeight: 18 }
let images: ImageFilter | null = null
let renderPending = false
let forceNextRender = false
let needFullSnapshot = false
let terminalDirty = false
let scrollOffsetDirty = false
let edgeCache: { readonly key: string; readonly row: RenderRow | null } | null = null
let waiters: Array<{ resolve(): void; reject(err: Error): void }> = []
const fontFaces: FontFace[] = []

const syncGate = new SyncOutputGate((forced) => {
  if (!terminal || !renderer) return
  terminalDirty = true
  void scheduleRender(forced)
})

const smoothScroll = new SmoothScrollController({
  onNeedRender: () => {
    if (!terminal || !renderer) return
    scrollOffsetDirty = true
    void scheduleRender()
  },
})

function clearEdgeCache(): void {
  edgeCache = null
}

function readEdgeRow(t: CoreTerminal, state: TerminalBufferState, offsetY: number): RenderRow | null {
  const spec = edgeRowSpec(state, offsetY)
  if (!spec) return null
  const key = `${state.revision}:${state.viewportY}:${spec.side}`
  if (edgeCache?.key === key) return edgeCache.row
  const snap = t.readBuffer({ start: spec.bufferIndex, end: spec.bufferIndex + 1 })
  const raw = snap.rows[0]
  const row: RenderRow | null =
    raw && raw.index === spec.bufferIndex
      ? {
          y: spec.rowY,
          text: raw.text,
          cells: raw.cells,
          wrapped: raw.wrapped,
          wrapContinuation: raw.wrapContinuation,
          selection: raw.selection,
        }
      : null
  edgeCache = { key, row }
  return row
}

function post(msg: WorkerToMain, transfer?: Transferable[]): void {
  scope.postMessage(msg, transfer ?? [])
}

function isSyncMode(t: CoreTerminal): boolean {
  return t.bufferState().modes?.synchronizedOutputMode === true
}

function scheduleRender(force = false): Promise<void> {
  if (force) forceNextRender = true
  const p = new Promise<void>((resolve, reject) => waiters.push({ resolve, reject }))
  p.catch(() => undefined)
  if (renderPending) return p
  renderPending = true
  const run = () => {
    renderPending = false
    const forced = forceNextRender
    forceNextRender = false
    const t = terminal
    const r = renderer
    if (!t || !r) return
    const batch = waiters
    waiters = []
    if (!forced && syncGate.shouldDeferFrame(isSyncMode(t))) {
      for (const w of batch) w.resolve()
      return
    }
    syncGate.noteRendered()
    const full = needFullSnapshot
    needFullSnapshot = false
    try {
      const tick = smoothScroll.tick(t)
      if (tick.scrolled) terminalDirty = true
      if (tick.carryChanged) scrollOffsetDirty = true
      const state = t.bufferState()
      if (smoothScroll.clamp(state)) scrollOffsetDirty = true
      const offsetY = smoothScroll.pixelOffset(r.cellHeight)
      const edgeRow = readEdgeRow(t, state, offsetY)
      if (terminalDirty || full || !r.snapshot) {
        terminalDirty = false
        scrollOffsetDirty = false
        r.render(full ? t.viewport() : t.render(), offsetY, edgeRow)
        post({ type: "rendered", state })
      } else if (scrollOffsetDirty) {
        scrollOffsetDirty = false
        r.setScrollOffset(offsetY, edgeRow)
      }
      for (const w of batch) w.resolve()
      if (smoothScroll.animating) void scheduleRender()
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err))
      for (const w of batch) w.reject(e)
      post({ type: "error", message: e.message })
    }
  }
  if (typeof scope.requestAnimationFrame === "function") scope.requestAnimationFrame(run)
  else queueMicrotask(run)
  return p
}

function attachImages(t: CoreTerminal): ImageFilter {
  const encoder = new TextEncoder()
  const bitmap = (source: PixelSource): Promise<ImageBitmap> =>
    source.rgba
      ? createImageBitmap(new ImageData(source.rgba, source.width, source.height))
      : createImageBitmap(new Blob([source.encoded ?? new Uint8Array()]))
  return new ImageFilter({
    write: (bytes) => t.write(bytes),
    cursor: () => {
      const s = t.bufferState()
      return { x: s.cursorX, y: s.cursorY }
    },
    geometry: () => t.geometry,
    viewport: () => t.viewport(),
    reply: (text) => {
      const data = encoder.encode(text).buffer as ArrayBuffer
      post({ type: "input", data, source: "reply" }, [data])
    },
    emit: (event) => post({ type: "image", event }),
    pixels: (key, source) => {
      void bitmap(source).then(
        (b) => post({ type: "image", event: { type: "bitmap", key, bitmap: b } }, [b]),
        () => {},
      )
    },
  })
}

async function handleInit(msg: Extract<MainToWorker, { type: "init" }>): Promise<void> {
  const o = msg.options
  const resolvedTheme = resolveTerminalTheme(o.theme)
  const [nextRuntime, nextRenderer] = await Promise.all([
    createCoreRuntime({ wasm: o.wasm, callbacksWasm: o.callbacksWasm }),
    GhosttyRenderer.create(o.backgroundCanvases, o.textCanvas, o.metrics, resolvedTheme.background),
  ])
  runtime = nextRuntime
  renderer = nextRenderer
  terminal = runtime.createTerminal({
    cols: o.cols,
    rows: o.rows,
    cellWidthPx: o.metrics.cellWidth,
    cellHeightPx: o.metrics.cellHeight,
    scrollbackLines: o.scrollbackLines,
    theme: o.theme,
    defaultCursorStyle: o.defaultCursorStyle,
    defaultCursorBlink: o.defaultCursorBlink,
  })
  geometry = { cols: o.cols, rows: o.rows, cellWidth: o.metrics.cellWidth, cellHeight: o.metrics.cellHeight }
  ext = await extendGhostty(runtime, terminal, o.callbacksWasm, () => geometry)
  renderer.setLigatures(o.ligatures)
  terminal.on("input", ({ data, source }) => {
    const copy = data.slice().buffer
    post({ type: "input", data: copy, source }, [copy])
  })
  terminal.on("clipboardWrite", (request) => post({ type: "clipboardWrite", request }))
  images = attachImages(terminal)
  renderer.onSurfaceChange((surfaceIndex) => post({ type: "surfaceChange", surfaceIndex }))
  post({ type: "ready", backend: renderer.backend, surfaceIndex: renderer.surfaceIndex })
}

function renderImmediate(t: NonNullable<typeof terminal>, r: NonNullable<typeof renderer>): void {
  const state = t.bufferState()
  smoothScroll.clamp(state)
  const offsetY = smoothScroll.pixelOffset(r.cellHeight)
  r.render(t.viewport(), offsetY, readEdgeRow(t, state, offsetY))
  post({ type: "rendered", state })
}

async function handleTheme(
  t: NonNullable<typeof terminal>,
  r: NonNullable<typeof renderer>,
  msg: Extract<MainToWorker, { type: "theme" }>,
): Promise<void> {
  clearEdgeCache()
  const wasLight = resolveTerminalTheme(t.theme).appearance === "light"
  await t.setTheme(msg.theme)
  const light = resolveTerminalTheme(t.theme).appearance === "light"
  const report = light !== wasLight ? ext?.colorSchemeReport(light) : null
  if (report) {
    const data = new TextEncoder().encode(report).buffer as ArrayBuffer
    post({ type: "input", data, source: "reply" }, [data])
  }
  if (!syncGate.holding && !isSyncMode(t)) renderImmediate(t, r)
  else {
    terminalDirty = true
    needFullSnapshot = true
  }
  post({ type: "themed", requestId: msg.requestId })
}

function handleDispose(t: NonNullable<typeof terminal>, r: NonNullable<typeof renderer>): void {
  syncGate.dispose()
  smoothScroll.dispose()
  clearEdgeCache()
  terminalDirty = false
  scrollOffsetDirty = false
  for (const face of fontFaces.splice(0)) scope.fonts?.delete(face)
  for (const w of waiters.splice(0)) w.reject(new Error("Terminal disposed"))
  r.dispose()
  t.dispose()
  runtime?.dispose()
  renderer = null
  terminal = null
  images = null
  runtime = null
}

async function handleScrollMessage(
  t: NonNullable<typeof terminal>,
  msg: Extract<MainToWorker, { type: "scroll" | "scrollSmooth" | "scrollGlide" | "scrollSettle" | "scrollReset" }>,
): Promise<void> {
  if (msg.type === "scroll") {
    smoothScroll.reset()
    clearEdgeCache()
    if (msg.delta === "top") t.scrollToTop()
    else if (msg.delta === "bottom") t.scrollToBottom()
    else t.scrollLines(msg.delta)
    terminalDirty = true
    await scheduleRender()
    return
  }
  if (msg.type === "scrollSmooth") {
    const step = smoothScroll.by(msg.delta, t)
    if (step.scrolled) terminalDirty = true
    if (step.carryChanged) scrollOffsetDirty = true
    if (step.scrolled || step.carryChanged) void scheduleRender()
    return
  }
  if (msg.type === "scrollGlide") return smoothScroll.glide(msg.delta)
  if (msg.type === "scrollSettle") return smoothScroll.settle()
  if (smoothScroll.reset()) {
    clearEdgeCache()
    scrollOffsetDirty = true
    void scheduleRender()
  }
}

async function handleInputMessage(
  t: NonNullable<typeof terminal>,
  r: NonNullable<typeof renderer>,
  msg: Extract<
    MainToWorker,
    { type: "key" | "pointer" | "wheel" | "text" | "paste" | "clearSelection" | "selectAll" | "defaultCursor" }
  >,
): Promise<void> {
  if (msg.type === "key") t.key(msg.input)
  else if (msg.type === "pointer") {
    clearEdgeCache()
    const offsetY = smoothScroll.pixelOffset(r.cellHeight)
    const input =
      offsetY !== 0 ? { ...msg.input, y: Math.max(0, Math.min(r.height - 1, msg.input.y - offsetY)) } : msg.input
    const selecting = input.forceSelection || (t.bufferState().modes?.mouseTrackingMode ?? "none") === "none"
    t.pointer(selecting ? selectFromCellMiddle(input, geometry.cellWidth) : input)
  } else if (msg.type === "wheel") {
    smoothScroll.reset()
    clearEdgeCache()
    t.wheel(msg.input, msg.lines)
  } else if (msg.type === "text") t.text(msg.data)
  else if (msg.type === "paste") t.paste(msg.data)
  else if (msg.type === "clearSelection") {
    clearEdgeCache()
    t.clearSelection()
  } else if (msg.type === "selectAll") {
    clearEdgeCache()
    t.selectAll()
  } else t.setDefaultCursor(msg.style, msg.blink)
  terminalDirty = true
  await scheduleRender()
}

async function handleMessage(msg: MainToWorker): Promise<void> {
  if (msg.type === "init") return handleInit(msg)
  const t = terminal
  const r = renderer
  if (!t || !r) return

  switch (msg.type) {
    case "write": {
      const bytes = new Uint8Array(msg.data)
      if (images) images.write(bytes)
      else t.write(bytes)
      terminalDirty = true
      if (!syncGate.observeWrite(bytes, isSyncMode(t))) await scheduleRender()
      if (msg.requestId !== undefined) post({ type: "written", requestId: msg.requestId })
      return
    }
    case "resize":
      smoothScroll.reset()
      clearEdgeCache()
      geometry = {
        cols: msg.cols,
        rows: msg.rows,
        cellWidth: msg.metrics.cellWidth,
        cellHeight: msg.metrics.cellHeight,
      }
      if (ext) ext.resize(msg.cols, msg.rows, msg.metrics.cellWidth, msg.metrics.cellHeight)
      else t.resize(msg.cols, msg.rows, msg.metrics.cellWidth, msg.metrics.cellHeight)
      r.resize(msg.metrics)
      terminalDirty = true
      needFullSnapshot = true
      await scheduleRender()
      return
    case "key":
    case "pointer":
    case "wheel":
    case "text":
    case "paste":
    case "clearSelection":
    case "selectAll":
    case "defaultCursor":
      return handleInputMessage(t, r, msg)
    case "focus":
      t.focus(msg.focused)
      r.setFocused(msg.focused)
      return
    case "scroll":
    case "scrollSmooth":
    case "scrollGlide":
    case "scrollSettle":
    case "scrollReset":
      return handleScrollMessage(t, msg)
    case "parsed":
      post({ type: "written", requestId: msg.requestId })
      return
    case "getSelection":
      post({ type: "selection", requestId: msg.requestId, value: t.getSelection() })
      return
    case "viewport":
      if (!syncGate.holding && !isSyncMode(t) && renderPending) await scheduleRender()
      post({ type: "viewport", requestId: msg.requestId, value: r.snapshot ?? t.viewport() })
      return
    case "buffer":
      if (renderPending && !syncGate.holding) await scheduleRender()
      post({ type: "buffer", requestId: msg.requestId, value: t.readBuffer(msg.range) })
      return
    case "loadFont": {
      const face = await new FontFace(msg.face.family, msg.face.source, msg.face.descriptors).load()
      scope.fonts?.add(face)
      fontFaces.push(face)
      r.fontsLoaded()
      post({ type: "fontLoaded", requestId: msg.requestId })
      return
    }
    case "theme":
      return handleTheme(t, r, msg)
    case "scrollback":
      t.setScrollbackLines(msg.lines)
      return
    case "repaint":
      clearEdgeCache()
      if (syncGate.holding || isSyncMode(t)) r.repaintAll()
      else renderImmediate(t, r)
      return
    case "ligatures":
      r.setLigatures(msg.on)
      return
    case "dispose":
      handleDispose(t, r)
      return
  }
}

scope.onmessage = (event) => {
  void handleMessage(event.data).catch((err) => {
    const reqId = "requestId" in event.data ? event.data.requestId : undefined
    post({
      type: "error",
      ...(reqId !== undefined ? { requestId: reqId } : {}),
      message: err instanceof Error ? err.message : String(err),
    })
  })
}
