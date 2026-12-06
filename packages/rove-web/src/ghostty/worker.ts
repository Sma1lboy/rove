import { type CoreRuntime, type CoreTerminal, createCoreRuntime, resolveTerminalTheme } from "@gespenst/core/headless"
import type { MainToWorker, WorkerToMain } from "./protocol.ts"
import { GhosttyRenderer } from "./renderer.ts"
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
let renderPending = false
let forceNextRender = false
let needFullSnapshot = false
let waiters: Array<{ resolve(): void; reject(err: Error): void }> = []
const fontFaces: FontFace[] = []

const syncGate = new SyncOutputGate((forced) => {
  if (!terminal || !renderer) return
  void scheduleRender(forced)
})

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
      r.render(full ? t.viewport() : t.render())
      post({ type: "rendered", state: t.bufferState() })
      for (const w of batch) w.resolve()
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

async function handleMessage(msg: MainToWorker): Promise<void> {
  if (msg.type === "init") {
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
    terminal.on("input", ({ data, source }) => {
      const copy = data.slice().buffer
      post({ type: "input", data: copy, source }, [copy])
    })
    terminal.on("clipboardWrite", (request) => post({ type: "clipboardWrite", request }))
    post({ type: "ready", backend: renderer.backend, surfaceIndex: renderer.surfaceIndex })
    return
  }

  const t = terminal
  const r = renderer
  if (!t || !r) return

  switch (msg.type) {
    case "write": {
      const bytes = new Uint8Array(msg.data)
      t.write(bytes)
      if (syncGate.observeWrite(bytes, isSyncMode(t))) {
        if (msg.requestId !== undefined) post({ type: "written", requestId: msg.requestId })
        return
      }
      await scheduleRender()
      if (msg.requestId !== undefined) post({ type: "written", requestId: msg.requestId })
      return
    }
    case "resize":
      t.resize(msg.cols, msg.rows, msg.metrics.cellWidth, msg.metrics.cellHeight)
      r.resize(msg.metrics)
      needFullSnapshot = true
      await scheduleRender()
      return
    case "key":
      t.key(msg.input)
      await scheduleRender()
      return
    case "pointer":
      t.pointer(msg.input)
      await scheduleRender()
      return
    case "wheel":
      t.wheel(msg.input, msg.lines)
      await scheduleRender()
      return
    case "text":
      t.text(msg.data)
      await scheduleRender()
      return
    case "paste":
      t.paste(msg.data)
      await scheduleRender()
      return
    case "focus":
      t.focus(msg.focused)
      r.setFocused(msg.focused)
      return
    case "scroll":
      if (msg.delta === "top") t.scrollToTop()
      else if (msg.delta === "bottom") t.scrollToBottom()
      else t.scrollLines(msg.delta)
      await scheduleRender()
      return
    case "clearSelection":
      t.clearSelection()
      await scheduleRender()
      return
    case "selectAll":
      t.selectAll()
      await scheduleRender()
      return
    case "getSelection":
      post({ type: "selection", requestId: msg.requestId, value: t.getSelection() })
      return
    case "viewport":
      if (syncGate.holding || isSyncMode(t)) {
        post({ type: "viewport", requestId: msg.requestId, value: r.snapshot ?? t.viewport() })
        return
      }
      if (renderPending) await scheduleRender()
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
      r.repaintAll()
      post({ type: "fontLoaded", requestId: msg.requestId })
      return
    }
    case "theme":
      await t.setTheme(msg.theme)
      if (!syncGate.holding && !isSyncMode(t)) {
        r.render(t.viewport())
        post({ type: "rendered", state: t.bufferState() })
      } else {
        needFullSnapshot = true
      }
      post({ type: "themed", requestId: msg.requestId })
      return
    case "scrollback":
      t.setScrollbackLines(msg.lines)
      return
    case "defaultCursor":
      t.setDefaultCursor(msg.style, msg.blink)
      await scheduleRender()
      return
    case "repaint":
      if (syncGate.holding || isSyncMode(t)) {
        r.repaintAll()
      } else {
        r.render(t.viewport())
        post({ type: "rendered", state: t.bufferState() })
      }
      return
    case "dispose":
      syncGate.dispose()
      for (const face of fontFaces.splice(0)) scope.fonts?.delete(face)
      for (const w of waiters.splice(0)) w.reject(new Error("Terminal disposed"))
      r.dispose()
      t.dispose()
      runtime?.dispose()
      renderer = null
      terminal = null
      runtime = null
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
