import { type IntervalHistogram, monitorEventLoopDelay } from "node:perf_hooks"
import { type IpcMainInvokeEvent, app, ipcMain } from "electron"
import type {
  GhosttyManager,
  NativeTerminalAppearance,
  NativeTerminalCreateOpts,
  NativeTerminalKeyEvent,
} from "./ghostty-manager"

let mainLoopHist: IntervalHistogram | null = null
let mainLoopLongCount = 0
let mainLoopLongTotalMs = 0
let mainLoopTimer: ReturnType<typeof setInterval> | null = null
let mainLoopLastTick = 0

function ensureMainLoopMonitor(): void {
  if (mainLoopHist) return
  mainLoopHist = monitorEventLoopDelay({ resolution: 1 })
  mainLoopHist.enable()
  mainLoopLastTick = performance.now()
  mainLoopTimer = setInterval(() => {
    const now = performance.now()
    const lag = now - mainLoopLastTick - 10
    mainLoopLastTick = now
    if (lag > 50) {
      mainLoopLongCount++
      mainLoopLongTotalMs += lag
    }
  }, 10)
  mainLoopTimer.unref()
}

export function registerGhosttyRendererIpc(manager: GhosttyManager, allowedOrigin: () => string | null): void {
  const assertAllowed = (event: IpcMainInvokeEvent): void => {
    const expected = allowedOrigin()
    const url = event.senderFrame?.url
    if (!expected || !url) throw new Error("unauthorized terminal IPC sender")
    let actual: string
    try {
      actual = new URL(url).origin
    } catch {
      throw new Error("unauthorized terminal IPC sender")
    }
    if (actual !== expected) throw new Error("unauthorized terminal IPC sender")
  }
  const handle = <Args extends unknown[], R>(channel: string, fn: (...args: Args) => Promise<R> | R): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, ...args) => {
      assertAllowed(event)
      return fn(...(args as Args))
    })
  }
  const on = <Args extends unknown[]>(channel: string, fn: (...args: Args) => void): void => {
    ipcMain.removeAllListeners(channel)
    ipcMain.on(channel, (event, ...args) => {
      try {
        assertAllowed(event as unknown as IpcMainInvokeEvent)
        fn(...(args as Args))
      } catch {}
    })
  }

  ipcMain.removeAllListeners("rove-term:available")
  ipcMain.on("rove-term:available", (event) => {
    try {
      assertAllowed(event as unknown as IpcMainInvokeEvent)
      event.returnValue = manager.isAvailable()
    } catch {
      event.returnValue = false
    }
  })

  ipcMain.removeAllListeners("rove-term:force-enabled")
  ipcMain.on("rove-term:force-enabled", (event) => {
    try {
      assertAllowed(event as unknown as IpcMainInvokeEvent)
      event.returnValue = process.env.ROVE_DESKTOP_GHOSTTY === "1" && manager.isAvailable()
    } catch {
      event.returnValue = false
    }
  })

  handle("rove-term:create", (opts: NativeTerminalCreateOpts) => manager.create(opts))
  handle("rove-term:resize", (id: string, width: number, height: number, scale: number) =>
    manager.resize(id, width, height, scale),
  )
  handle("rove-term:appearance", (id: string, appearance: NativeTerminalAppearance) =>
    manager.setAppearance(id, appearance),
  )
  handle("rove-term:reattach", (id: string) => manager.reattach(id))
  handle("rove-term:action", (id: string, name: string) => manager.performAction(id, name))
  handle("rove-term:selection", (id: string) => manager.getSelection(id))
  handle("rove-term:ime-point", (id: string) => manager.getImePoint(id))
  handle("rove-term:destroy", (id: string) => manager.destroy(id))

  on("rove-term:key", (id: string, ev: NativeTerminalKeyEvent) => void manager.sendKey(id, ev))
  on("rove-term:text", (id: string, text: string) => manager.sendText(id, text))
  on("rove-term:preedit", (id: string, text: string | null) => manager.sendPreedit(id, text))
  on("rove-term:paste", (id: string, text: string) => manager.sendPaste(id, text))
  on("rove-term:input", (id: string, data: string) => manager.input(id, data))
  on("rove-term:focus", (id: string, focused: boolean) => manager.setFocus(id, focused))
  on("rove-term:visible", (id: string, visible: boolean) => manager.setVisible(id, visible))
  on("rove-term:mouse-pos", (id: string, x: number, y: number, mods: number) => manager.mousePos(id, x, y, mods))
  on(
    "rove-term:mouse-button",
    (id: string, pressed: boolean, button: number, mods: number) => void manager.mouseButton(id, pressed, button, mods),
  )
  on("rove-term:mouse-scroll", (id: string, dx: number, dy: number, precision: boolean, momentum?: number) =>
    manager.mouseScroll(id, dx, dy, precision, momentum ?? 0),
  )

  if (process.env.ROVE_DESKTOP_BENCH === "1") {
    ensureMainLoopMonitor()
    handle("rove-term:bench-list", () => manager.listSurfaces())
    handle("rove-term:bench-viewport", (id: string) => manager.readViewport(id))
    handle("rove-term:bench-reset-metrics", () => {
      mainLoopHist?.reset()
      mainLoopLongCount = 0
      mainLoopLongTotalMs = 0
      mainLoopLastTick = performance.now()
      manager.benchResetStats()
      return true
    })
    handle("rove-term:bench-metrics", () => {
      const h = mainLoopHist
      return {
        mainPid: process.pid,
        mainLoop: h
          ? {
              p50Ms: h.percentile(50) / 1e6,
              p99Ms: h.percentile(99) / 1e6,
              maxMs: h.max / 1e6,
              longCountOver50ms: mainLoopLongCount,
              longTotalMsOver50ms: mainLoopLongTotalMs,
            }
          : null,
        ghosttyStats: manager.benchStats(),
        appMetrics: app.getAppMetrics().map((m) => ({
          pid: m.pid,
          type: m.type,
          memoryKB: m.memory?.workingSetSize ?? 0,
          cpuPercent: m.cpu?.percentCPUUsage ?? 0,
          cumulativeCpuSec: m.cpu?.cumulativeCPUUsage ?? 0,
        })),
      }
    })
  }
}
