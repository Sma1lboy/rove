import { isDev } from "@sma1lboy/rove-core/env.ts"
import { type ParkedScreen, type TaskPty, type TaskPtyOpts, createTaskPty } from "./pty"

export type AcquireOpts = Omit<TaskPtyOpts, "taskId" | "cwd">

const PARK_AFTER_MS = 120_000
const PARK_SWEEP_MS = 30_000
export const PARK_QUIET_MS = 30_000

export type PtyFactory = (opts: TaskPtyOpts) => TaskPty

export class PtyRegistry {
  private readonly map = new Map<string, TaskPty>()
  private readonly parked = new Map<string, ParkedScreen>()
  private readonly factory: PtyFactory
  private sweepTimer: ReturnType<typeof setInterval> | null = null

  constructor(factory: PtyFactory = createTaskPty) {
    this.factory = factory
  }

  private ensureSweeper(): void {
    if (this.sweepTimer) return
    const timer = setInterval(() => this.parkIdle(PARK_AFTER_MS), PARK_SWEEP_MS)
    ;(timer as { unref?: () => void }).unref?.()
    this.sweepTimer = timer
  }

  private stopSweeper(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.sweepTimer = null
  }

  parkIdle(idleMs: number, now: number = Date.now()): string[] {
    const parked: string[] = []
    for (const [id, pty] of this.map) {
      if (pty.killed) continue
      if (!pty.detach || !pty.unwatchedSinceMs) continue
      const since = pty.unwatchedSinceMs()
      if (since === null || now - since < idleMs) continue
      const lastOut = pty.lastOutputAtMs?.() ?? null
      if (lastOut !== null && now - lastOut < PARK_QUIET_MS) continue
      const screen = pty.capturePark?.() ?? null
      try {
        pty.detach({
          parked: screen !== null,
          parkedScreenBytes: screen ? Buffer.byteLength(screen.serialized) : undefined,
        })
      } catch {}
      this.map.delete(id)
      if (screen) this.parked.set(id, screen)
      parked.push(id)
    }
    if (parked.length > 0 && isDev()) {
      const rss = Math.round(process.memoryUsage().rss / (1024 * 1024))
      console.error(`[rove pty] parked ${parked.length} idle terminal(s); ${this.map.size} live; rss=${rss}MB`)
    }
    return parked
  }

  acquire(taskId: string, cwd: string, opts: AcquireOpts = {}): TaskPty {
    const existing = this.map.get(taskId)
    if (existing && !existing.killed) return existing
    if (existing) this.map.delete(taskId)

    const restore = this.parked.get(taskId)
    if (restore) this.parked.delete(taskId)
    const pty = this.factory({ taskId, cwd, ...opts, ...(restore ? { restore } : {}) })
    this.map.set(taskId, pty)
    this.ensureSweeper()
    return pty
  }

  get(taskId: string): TaskPty | null {
    const pty = this.map.get(taskId)
    if (!pty) return null
    if (pty.killed) {
      this.map.delete(taskId)
      return null
    }
    return pty
  }

  has(taskId: string): boolean {
    return this.get(taskId) !== null
  }

  release(taskId: string): void {
    const pty = this.map.get(taskId)
    this.map.delete(taskId)
    this.parked.delete(taskId)
    if (!pty) return
    try {
      pty.kill()
    } catch {}
  }

  releaseWhere(predicate: (id: string) => boolean): void {
    const ids = Array.from(this.map.keys()).filter(predicate)
    for (const id of ids) this.release(id)
    for (const id of Array.from(this.parked.keys()).filter(predicate)) this.parked.delete(id)
  }

  releaseAll(): void {
    const ids = Array.from(this.map.keys())
    for (const id of ids) this.release(id)
    this.parked.clear()
    this.stopSweeper()
  }

  detachAll(): void {
    const ptys = Array.from(this.map.values())
    this.map.clear()
    this.parked.clear()
    this.stopSweeper()
    for (const pty of ptys) {
      try {
        if (pty.detach) pty.detach()
        else pty.kill()
      } catch {}
    }
  }

  reset(taskId: string, cwd: string, opts: AcquireOpts = {}): TaskPty {
    this.release(taskId)
    return this.acquire(taskId, cwd, opts)
  }

  reconnect(taskId: string, cwd: string, opts: AcquireOpts): TaskPty {
    const pty = this.map.get(taskId)
    this.map.delete(taskId)
    if (pty && !pty.killed) pty.detach?.()
    return this.acquire(taskId, cwd, opts)
  }

  resetIfCurrent(taskId: string, expected: TaskPty, cwd: string, opts: AcquireOpts = {}): TaskPty | null {
    if (expected.killed || this.map.get(taskId) !== expected) return null
    return this.reset(taskId, cwd, opts)
  }

  get size(): number {
    return this.map.size
  }

  entries(): readonly (readonly [string, TaskPty])[] {
    return [...this.map]
  }
}

let defaultRegistry: PtyRegistry | null = null

export function getDefaultPtyRegistry(): PtyRegistry {
  if (!defaultRegistry) defaultRegistry = new PtyRegistry()
  return defaultRegistry
}

export function _resetDefaultPtyRegistry(): void {
  if (defaultRegistry) defaultRegistry.releaseAll()
  defaultRegistry = null
}
