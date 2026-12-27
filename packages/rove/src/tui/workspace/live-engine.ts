import {
  type PsSnapshot,
  engineUnknownIn,
  foregroundEngineIn,
  parsePsSnapshot,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { descendantSnapshot } from "../../engine/proc-descendants"
import type { TaskPtyLike } from "../panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../panes/terminal/registry"

type PtyEntries = () => readonly (readonly [string, TaskPtyLike])[]

export interface LiveEngineStore {
  get(key: string): VendorId | null
  resolve(key: string): VendorId | null | undefined
  setAuxPids(pids: ReadonlyMap<string, number>): void
  subscribe(listener: () => void): () => void
  probe(): Promise<void>
  dispose(): void
}

export type LiveEngineOpts = {
  entries?: PtyEntries
  snapshot?: PsSnapshot
  intervalMs?: number
  releaseAfterMisses?: number
  maxQuietSkipMs?: number
  now?: () => number
}

function pruneGoneVendors(
  live: ReadonlySet<string>,
  pids: ReadonlyMap<string, number>,
  vendors: Map<string, VendorId>,
  misses: Map<string, number>,
  answered: Set<string>,
): boolean {
  let changed = false
  for (const key of [...vendors.keys()]) {
    if (live.has(key) && pids.has(key)) continue
    vendors.delete(key)
    misses.delete(key)
    changed = true
  }
  for (const key of [...answered]) {
    if (live.has(key) && pids.has(key)) continue
    answered.delete(key)
  }
  return changed
}

function applyProbedVendors(
  rows: ReturnType<typeof parsePsSnapshot>,
  pids: ReadonlyMap<string, number>,
  vendors: Map<string, VendorId>,
  misses: Map<string, number>,
  answered: Set<string>,
  releaseAfterMisses: number,
): boolean {
  let changed = false
  for (const [key, pid] of pids) {
    if (engineUnknownIn(rows, pid)) continue
    const vendor = foregroundEngineIn(rows, pid)?.vendor ?? null
    answered.add(key)
    const prev = vendors.get(key) ?? null
    if (vendor) {
      misses.delete(key)
      if (prev === vendor) continue
      vendors.set(key, vendor)
      changed = true
      continue
    }
    if (prev === null) continue
    const count = (misses.get(key) ?? 0) + 1
    if (count < releaseAfterMisses) {
      misses.set(key, count)
      continue
    }
    misses.delete(key)
    vendors.delete(key)
    changed = true
  }
  return changed
}

function collectEnginePids(
  auxPids: ReadonlyMap<string, number>,
  entries: PtyEntries,
): { pids: Map<string, number>; live: Set<string> } {
  const pids = new Map<string, number>()
  const live = new Set<string>()
  for (const [key, pid] of auxPids) {
    live.add(key)
    pids.set(key, pid)
  }
  for (const [key, pty] of entries()) {
    live.add(key)
    const pid = pty.shellPid ?? null
    if (pid !== null) pids.set(key, pid)
  }
  return { pids, live }
}

function isEngineWalkCurrent(
  lastWalk: { at: number; pids: Map<string, number>; out: Map<string, number | null> } | null,
  misses: ReadonlyMap<string, number>,
  nowMs: number,
  maxQuietSkipMs: number,
  auxPids: ReadonlyMap<string, number>,
  entries: PtyEntries,
): boolean {
  if (!lastWalk || misses.size > 0 || nowMs - lastWalk.at >= maxQuietSkipMs) return false
  const { pids } = collectEnginePids(auxPids, entries)
  if (pids.size !== lastWalk.pids.size) return false
  for (const [key, pid] of pids) if (lastWalk.pids.get(key) !== pid) return false
  const registry = new Map(entries())
  for (const key of pids.keys()) {
    const pty = registry.get(key)
    if (!pty?.lastOutputAtMs || pty.lastOutputAtMs() !== lastWalk.out.get(key)) return false
  }
  return true
}

export function createLiveEngines(opts: LiveEngineOpts = {}): LiveEngineStore {
  const entries = opts.entries ?? (() => getDefaultPtyRegistry().entries())
  const snapshot = opts.snapshot ?? descendantSnapshot
  const releaseAfterMisses = Math.max(1, opts.releaseAfterMisses ?? 2)
  const maxQuietSkipMs = opts.maxQuietSkipMs ?? 10_000
  const now = opts.now ?? Date.now
  const vendors = new Map<string, VendorId>()
  const misses = new Map<string, number>()
  const answered = new Set<string>()
  let auxPids: ReadonlyMap<string, number> = new Map()
  const listeners = new Set<() => void>()
  let disposed = false
  let lastWalk: { at: number; pids: Map<string, number>; out: Map<string, number | null> } | null = null

  const emit = (): void => {
    for (const l of listeners) l()
  }

  const outputStamps = (): Map<string, number | null> => {
    const out = new Map<string, number | null>()
    for (const [key, pty] of entries()) out.set(key, pty.lastOutputAtMs ? pty.lastOutputAtMs() : null)
    return out
  }

  const store: LiveEngineStore = {
    async probe() {
      if (disposed) return
      const { pids, live } = collectEnginePids(auxPids, entries)
      let changed = pruneGoneVendors(live, pids, vendors, misses, answered)
      const out = outputStamps()
      if (pids.size > 0) {
        let rows: ReturnType<typeof parsePsSnapshot>
        try {
          rows = parsePsSnapshot(await snapshot([...pids.values()]))
        } catch {
          lastWalk = null
          if (changed) emit()
          return
        }
        if (disposed) return
        lastWalk = { at: now(), pids, out }
        if (applyProbedVendors(rows, pids, vendors, misses, answered, releaseAfterMisses)) changed = true
      }
      if (changed) emit()
    },
    get(key) {
      return vendors.get(key) ?? null
    },
    resolve(key) {
      const vendor = vendors.get(key)
      if (vendor) return vendor
      return answered.has(key) ? null : undefined
    },
    setAuxPids(pids) {
      auxPids = pids
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      disposed = true
      listeners.clear()
      vendors.clear()
      misses.clear()
      answered.clear()
      clearInterval(handle)
    },
  }

  const handle = setInterval(() => {
    if (!isEngineWalkCurrent(lastWalk, misses, now(), maxQuietSkipMs, auxPids, entries)) void store.probe()
  }, opts.intervalMs ?? 2000)
  handle.unref?.()

  return store
}

let defaultStore: LiveEngineStore | null = null

export function getDefaultLiveEngines(): LiveEngineStore {
  if (!defaultStore) defaultStore = createLiveEngines()
  return defaultStore
}
