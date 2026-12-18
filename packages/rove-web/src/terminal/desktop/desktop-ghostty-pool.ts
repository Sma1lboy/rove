import { finishSessionTerminal } from "../../lib/perf-marks.ts"
import type { Notice, TermHandle } from "../term-contract.ts"
import { notePainted } from "../term-painted.ts"
import {
  type DesktopTerminalAppearance,
  type DesktopTerminalBridge,
  type DesktopTerminalEvent,
  desktopTerminal,
} from "./desktop-terminal.ts"

const PARKED_MAX = 8
const PARKED_IDLE_MS = 5 * 60_000
const GHOSTTY_SCREEN_POLL_MS = 400

export interface PooledGhosttyEntry {
  readonly key: string
  readonly surfaceId: string
  readonly canvas: HTMLCanvasElement
  readonly pooled: boolean
  readonly bridge: DesktopTerminalBridge
  cols: number
  rows: number
  hasSel: boolean
  back: number
  cursor: string
  notice: Notice
  lastSizeKey: string
  lastAppearanceKey: string
  painted: boolean
  offFrame: (() => void) | null
  screen: NonNullable<TermHandle["screen"]> | null
  parkedAt: number | null
  idleTimer: number | null
  activeListener: ((ev: DesktopTerminalEvent) => void) | null
}

const byStream = new Map<string, PooledGhosttyEntry>()
const bySurface = new Map<string, PooledGhosttyEntry>()
let parking: HTMLDivElement | null = null
let eventHooked = false
let unloadHooked = false

function parkingLot(): HTMLDivElement {
  if (!parking) {
    parking = document.createElement("div")
    parking.style.display = "none"
    document.body.append(parking)
  }
  return parking
}

function ensureGlobalHooks(bridge: DesktopTerminalBridge): void {
  if (!eventHooked) {
    eventHooked = true
    bridge.onEvent((ev) => {
      const entry = bySurface.get(ev.id)
      if (!entry) return
      if (ev.action === "size" && ev.cols && ev.rows) {
        entry.cols = ev.cols
        entry.rows = ev.rows
      } else if (ev.action === "scrollbar") {
        entry.back = Math.max(0, (ev.total ?? 0) - (ev.offset ?? 0) - (ev.len ?? 0))
      } else if (ev.action === "selection") {
        entry.hasSel = ev.selected === true
      } else if (ev.action === "cursor" && ev.cursor) {
        entry.cursor = ev.cursor
      } else if (ev.action === "notice" && ev.notice) {
        entry.notice = ev.notice
      } else if (ev.action === "exit") {
        entry.notice = { kind: "exited", code: ev.code ?? null }
        if (entry.parkedAt !== null && ev.code === null) {
          dropEntry(bridge, entry)
          return
        }
      }
      entry.activeListener?.(ev)
    })
  }
  if (!unloadHooked && typeof window !== "undefined") {
    unloadHooked = true
    window.addEventListener("beforeunload", () => {
      const b = desktopTerminal()
      if (!b) return
      for (const entry of [...bySurface.values()]) dropEntry(b, entry)
    })
  }
}

function clearIdleTimer(entry: PooledGhosttyEntry): void {
  if (entry.idleTimer !== null) {
    window.clearTimeout(entry.idleTimer)
    entry.idleTimer = null
  }
}

function dropEntry(bridge: DesktopTerminalBridge, entry: PooledGhosttyEntry): void {
  clearIdleTimer(entry)
  entry.offFrame?.()
  entry.offFrame = null
  entry.activeListener = null
  if (byStream.get(entry.key) === entry) byStream.delete(entry.key)
  bySurface.delete(entry.surfaceId)
  entry.canvas.remove()
  void bridge.destroy(entry.surfaceId)
}

function evictParked(bridge: DesktopTerminalBridge, maxParked: number): void {
  const parked: PooledGhosttyEntry[] = []
  for (const entry of byStream.values()) {
    if (entry.parkedAt !== null) parked.push(entry)
  }
  if (parked.length <= maxParked) return
  parked.sort((a, b) => (a.parkedAt ?? 0) - (b.parkedAt ?? 0))
  for (const entry of parked.slice(0, parked.length - maxParked)) dropEntry(bridge, entry)
}

function makeCanvas(surfaceId: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.dataset.ghosttyId = surfaceId
  canvas.style.width = "100%"
  canvas.style.height = "100%"
  canvas.style.display = "block"
  canvas.style.pointerEvents = "none"
  return canvas
}

export function appearanceKey(a: DesktopTerminalAppearance): string {
  return JSON.stringify(a)
}

export function peekParkedSurfaceId(expected: string): string | null {
  const entry = byStream.get(expected)
  return entry && entry.parkedAt !== null ? entry.surfaceId : null
}

export function liveGhosttyScreen(stream: string): NonNullable<TermHandle["screen"]> | null {
  const entry = byStream.get(stream)
  if (!entry || typeof entry.bridge.benchViewport !== "function") return null
  if (!entry.screen) {
    const readViewport = entry.bridge.benchViewport.bind(entry.bridge)
    const bridge = entry.bridge
    const id = entry.surfaceId
    entry.screen = {
      read: async () => {
        const text = await readViewport(id)
        return text.split("\n").map((line) => (line ? [{ text: line }] : []))
      },
      onWrite: (cb) => {
        const off = typeof bridge.onFrame === "function" ? bridge.onFrame(id, cb) : () => {}
        const timer = window.setInterval(cb, GHOSTTY_SCREEN_POLL_MS)
        return {
          dispose: () => {
            off()
            window.clearInterval(timer)
          },
        }
      },
    }
  }
  return entry.screen
}

export function leaseGhosttySurface(opts: {
  readonly bridge: DesktopTerminalBridge
  readonly expected: string
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly host: HTMLElement
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly appearance: DesktopTerminalAppearance
  readonly visible: boolean
  readonly focus: boolean
  readonly preferredSurfaceId?: string
}): { readonly entry: PooledGhosttyEntry; readonly reused: boolean; readonly release: () => void } {
  const { bridge, expected, host } = opts
  ensureGlobalHooks(bridge)
  const appKey = appearanceKey(opts.appearance)
  const sizeKey = `${Math.round(opts.width)},${Math.round(opts.height)},${opts.scale}`

  const existing = byStream.get(expected)
  if (existing && existing.parkedAt !== null) {
    clearIdleTimer(existing)
    existing.parkedAt = null
    host.insertBefore(existing.canvas, host.firstChild)
    bridge.setVisible(existing.surfaceId, opts.visible)
    if (opts.width > 1 && opts.height > 1 && existing.lastSizeKey !== sizeKey) {
      existing.lastSizeKey = sizeKey
      void bridge.resize(existing.surfaceId, opts.width, opts.height, opts.scale)
    }
    if (existing.lastAppearanceKey !== appKey) {
      existing.lastAppearanceKey = appKey
      void bridge.setAppearance(existing.surfaceId, opts.appearance)
    }
    bridge.setFocus(existing.surfaceId, opts.focus)
    existing.painted = true
    notePainted(opts.taskId)
    finishSessionTerminal(opts.taskId, "desktop-pool")
    return {
      entry: existing,
      reused: true,
      release: () => parkEntry(bridge, existing),
    }
  }

  const pooled = !existing
  if (pooled) evictParked(bridge, PARKED_MAX)
  const candidate = opts.preferredSurfaceId
  const surfaceId = candidate && !bySurface.has(candidate) ? candidate : `gt-${crypto.randomUUID()}`
  const canvas = makeCanvas(surfaceId)
  host.insertBefore(canvas, host.firstChild)

  const entry: PooledGhosttyEntry = {
    key: expected,
    surfaceId,
    canvas,
    pooled,
    bridge,
    cols: 0,
    rows: 0,
    hasSel: false,
    back: 0,
    cursor: "text",
    notice: { kind: "none" },
    lastSizeKey: sizeKey,
    lastAppearanceKey: appKey,
    painted: false,
    offFrame: null,
    screen: null,
    parkedAt: null,
    idleTimer: null,
    activeListener: null,
  }
  bySurface.set(surfaceId, entry)
  if (pooled) byStream.set(expected, entry)

  const markPainted = () => {
    if (entry.painted) return
    entry.painted = true
    entry.offFrame?.()
    entry.offFrame = null
    notePainted(opts.taskId)
  }
  entry.offFrame = typeof bridge.onFrame === "function" ? bridge.onFrame(surfaceId, markPainted) : null

  void Promise.resolve(
    bridge.create({
      id: surfaceId,
      taskId: opts.taskId,
      tabId: opts.tabId,
      leafId: opts.leafId,
      width: Math.max(16, opts.width),
      height: Math.max(16, opts.height),
      scale: opts.scale,
      appearance: opts.appearance,
      focus: opts.focus,
    }),
  ).then(
    (ok) => {
      finishSessionTerminal(opts.taskId, "cold")
      if (ok && (!opts.visible || !entry.offFrame)) markPainted()
    },
    () => {},
  )
  if (!opts.visible) bridge.setVisible(surfaceId, false)

  return {
    entry,
    reused: false,
    release: () => {
      if (!entry.pooled) dropEntry(bridge, entry)
      else parkEntry(bridge, entry)
    },
  }
}

function parkEntry(bridge: DesktopTerminalBridge, entry: PooledGhosttyEntry): void {
  if (bySurface.get(entry.surfaceId) !== entry) return
  entry.activeListener = null
  if (entry.parkedAt !== null) return
  bridge.setFocus(entry.surfaceId, false)
  bridge.setVisible(entry.surfaceId, false)
  entry.parkedAt = performance.now()
  parkingLot().append(entry.canvas)
  clearIdleTimer(entry)
  entry.idleTimer = window.setTimeout(() => {
    entry.idleTimer = null
    if (bySurface.get(entry.surfaceId) === entry && entry.parkedAt !== null) dropEntry(bridge, entry)
  }, PARKED_IDLE_MS)
  evictParked(bridge, PARKED_MAX)
}
