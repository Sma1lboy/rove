export const MAX_ENTRIES = 256

export type PerfDetail = Readonly<Record<string, string | number | boolean>>
export type TranscriptPaintSource = "memory-lru" | "prefetch" | "swr" | "network"
export type TerminalReadySource = "pool-warm" | "desktop-pool" | "cold"

export interface PerfMeta {
  readonly source?: string
  readonly detail?: PerfDetail
}

export interface PerfEntry {
  readonly name: string
  readonly ms: number
  readonly at: number
  readonly source?: string
  readonly detail?: PerfDetail
}

export interface PerfStat {
  readonly count: number
  readonly p50: number
  readonly p95: number
  readonly max: number
  readonly lastMs: number
  readonly sources: Readonly<Record<string, number>>
}

export interface PerfGlobal {
  readonly summary: (prefix?: string) => Record<string, PerfStat>
  readonly entries: (prefix?: string) => PerfEntry[]
  readonly reset: () => void
}

interface PendingSwitch {
  readonly taskId: string
  readonly startedAt: number
  transcriptDone: boolean
  terminalDone: boolean
}

const ring: Array<PerfEntry | undefined> = new Array<PerfEntry | undefined>(MAX_ENTRIES)
let writeIndex = 0
let entryCount = 0
let pendingSwitch: PendingSwitch | null = null

export function perfNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()
}

function safeMark(name: string, detail?: unknown): void {
  try {
    if (typeof performance !== "undefined" && typeof performance.mark === "function")
      performance.mark(name, detail !== undefined ? { detail } : undefined)
  } catch {}
}

function safeMeasure(name: string, start: number, duration: number, detail?: unknown): void {
  try {
    if (typeof performance !== "undefined" && typeof performance.measure === "function")
      performance.measure(name, detail !== undefined ? { start, duration, detail } : { start, duration })
  } catch {}
}

function pushEntry(entry: PerfEntry): void {
  ring[writeIndex] = entry
  writeIndex = (writeIndex + 1) % MAX_ENTRIES
  if (entryCount < MAX_ENTRIES) entryCount++
}

export function recordPerf(name: string, ms: number, meta?: PerfMeta): number {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : 0
  const at = perfNow()
  pushEntry({
    name,
    ms: safeMs,
    at,
    ...(meta?.source !== undefined ? { source: meta.source } : {}),
    ...(meta?.detail !== undefined ? { detail: meta.detail } : {}),
  })
  safeMeasure(name, Math.max(0, at - safeMs), safeMs, meta)
  return safeMs
}

export function startPerf(name: string, meta?: PerfMeta): (endMeta?: PerfMeta) => number {
  const startedAt = perfNow()
  let done = false
  return (endMeta?: PerfMeta): number => {
    if (done) return 0
    done = true
    const elapsed = Math.max(0, perfNow() - startedAt)
    const source = endMeta?.source ?? meta?.source
    const detail =
      meta?.detail && endMeta?.detail ? { ...meta.detail, ...endMeta.detail } : (endMeta?.detail ?? meta?.detail)
    return recordPerf(
      name,
      elapsed,
      source !== undefined || detail !== undefined
        ? { ...(source !== undefined ? { source } : {}), ...(detail !== undefined ? { detail } : {}) }
        : undefined,
    )
  }
}

export function markPerf(name: string, meta?: PerfMeta): number {
  const at = perfNow()
  pushEntry({
    name,
    ms: at,
    at,
    ...(meta?.source !== undefined ? { source: meta.source } : {}),
    ...(meta?.detail !== undefined ? { detail: meta.detail } : {}),
  })
  safeMark(name, meta)
  return at
}

export function perfEntries(prefix?: string): PerfEntry[] {
  const out: PerfEntry[] = []
  const start = entryCount < MAX_ENTRIES ? 0 : writeIndex
  for (let i = 0; i < entryCount; i++) {
    const entry = ring[(start + i) % MAX_ENTRIES]
    if (entry && (!prefix || entry.name.startsWith(prefix))) out.push(entry)
  }
  return out
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] ?? 0
}

export function perfSummary(prefix?: string): Record<string, PerfStat> {
  const groups = new Map<string, { values: number[]; lastMs: number; sources: Record<string, number> }>()
  for (const entry of perfEntries(prefix)) {
    let group = groups.get(entry.name)
    if (!group) {
      group = { values: [], lastMs: entry.ms, sources: {} }
      groups.set(entry.name, group)
    }
    group.values.push(entry.ms)
    group.lastMs = entry.ms
    if (entry.source !== undefined) group.sources[entry.source] = (group.sources[entry.source] ?? 0) + 1
  }
  const summary: Record<string, PerfStat> = {}
  for (const [name, group] of groups) {
    const sorted = group.values.sort((a, b) => a - b)
    summary[name] = {
      count: sorted.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      max: sorted[sorted.length - 1] ?? 0,
      lastMs: group.lastMs,
      sources: group.sources,
    }
  }
  return summary
}

export function resetPerf(): void {
  ring.fill(undefined)
  writeIndex = 0
  entryCount = 0
  pendingSwitch = null
  try {
    if (typeof performance !== "undefined") {
      if (typeof performance.clearMarks === "function") performance.clearMarks()
      if (typeof performance.clearMeasures === "function") performance.clearMeasures()
    }
  } catch {}
}

export function markSessionSwitch(taskId: string): void {
  if (!taskId) return
  pendingSwitch = { taskId, startedAt: perfNow(), transcriptDone: false, terminalDone: false }
}

export function finishSessionTranscript(taskId: string, source: TranscriptPaintSource): number | null {
  if (!pendingSwitch || pendingSwitch.taskId !== taskId || pendingSwitch.transcriptDone) return null
  pendingSwitch.transcriptDone = true
  return recordPerf("session:transcript-paint", perfNow() - pendingSwitch.startedAt, { source, detail: { taskId } })
}

export function finishSessionTerminal(taskId: string, source: TerminalReadySource): number | null {
  if (!pendingSwitch || pendingSwitch.taskId !== taskId || pendingSwitch.terminalDone) return null
  pendingSwitch.terminalDone = true
  return recordPerf("session:terminal-ready", perfNow() - pendingSwitch.startedAt, { source, detail: { taskId } })
}

export function installPerfGlobal(): PerfGlobal {
  const api: PerfGlobal = { summary: perfSummary, entries: perfEntries, reset: resetPerf }
  Reflect.set(globalThis, "__rovePerf", api)
  return api
}
