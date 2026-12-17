export interface SwrCacheOptions {
  readonly maxEntries: number
  readonly freshMs: number
  readonly staleMs?: number
  readonly now?: () => number
  readonly name?: string
}

export interface SwrCacheStats {
  readonly hits: number
  readonly staleHits: number
  readonly misses: number
  readonly refreshes: number
}

export function tracePerf(op: string, source: string, startMs: number): void {
  if (process.env.ROVE_PERF_TRACE !== "1") return
  process.stderr.write(`[perf] ${op} ${source} ${(performance.now() - startMs).toFixed(2)}ms\n`)
}

interface Entry<V> {
  readonly at: number
  readonly value: V
}

export class SwrCache<K, V> {
  private readonly map = new Map<K, Entry<V>>()
  private readonly inflight = new Map<K, Promise<V>>()
  private readonly maxEntries: number
  private readonly freshMs: number
  private readonly staleMs: number
  private readonly now: () => number
  private readonly name: string
  private hits = 0
  private staleHits = 0
  private misses = 0
  private refreshes = 0

  constructor(opts: SwrCacheOptions) {
    this.maxEntries = opts.maxEntries
    this.freshMs = opts.freshMs
    this.staleMs = opts.staleMs ?? Number.POSITIVE_INFINITY
    this.now = opts.now ?? Date.now
    this.name = opts.name ?? "swr"
  }

  stats(): SwrCacheStats {
    return {
      hits: this.hits,
      staleHits: this.staleHits,
      misses: this.misses,
      refreshes: this.refreshes,
    }
  }

  getFresh(key: K): V | undefined {
    const trace = process.env.ROVE_PERF_TRACE === "1"
    const t0 = trace ? performance.now() : 0
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (this.now() - hit.at >= this.freshMs) return undefined
    this.touch(key, hit)
    this.hits += 1
    if (trace) tracePerf(this.name, "fresh", t0)
    return hit.value
  }

  get(
    key: K,
    load: () => Promise<V>,
    opts?: { readonly fresh?: boolean; readonly shouldCache?: (value: V) => boolean },
  ): Promise<V> {
    const trace = process.env.ROVE_PERF_TRACE === "1"
    const t0 = trace ? performance.now() : 0
    const now = this.now()
    const hit = this.map.get(key)
    const forceFresh = opts?.fresh === true
    if (!forceFresh && hit) {
      const age = now - hit.at
      if (age < this.freshMs) {
        this.touch(key, hit)
        this.hits += 1
        if (trace) tracePerf(this.name, "fresh", t0)
        return Promise.resolve(hit.value)
      }
      if (age < this.staleMs) {
        this.touch(key, hit)
        this.staleHits += 1
        if (!this.inflight.has(key)) {
          this.refreshes += 1
          void this.runLoad(key, load, opts?.shouldCache, "refresh", t0, trace).catch(() => {})
        }
        if (trace) tracePerf(this.name, "stale", t0)
        return Promise.resolve(hit.value)
      }
    }
    this.misses += 1
    const existing = this.inflight.get(key)
    if (existing && !forceFresh) {
      return trace ? existing.finally(() => tracePerf(this.name, "inflight", t0)) : existing
    }
    return this.runLoad(key, load, opts?.shouldCache, "miss", t0, trace)
  }

  set(key: K, value: V): void {
    this.touch(key, { at: this.now(), value })
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  delete(key: K): void {
    this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
  }

  private runLoad(
    key: K,
    load: () => Promise<V>,
    shouldCache: ((value: V) => boolean) | undefined,
    source: string,
    startMs: number,
    trace: boolean,
  ): Promise<V> {
    const work = load().then((value) => {
      if (!shouldCache || shouldCache(value)) this.set(key, value)
      return value
    })
    this.inflight.set(key, work)
    const cleanup = (): void => {
      if (this.inflight.get(key) === work) this.inflight.delete(key)
      if (trace) tracePerf(this.name, source, startMs)
    }
    work.then(cleanup, cleanup)
    return work
  }

  private touch(key: K, entry: Entry<V>): void {
    this.map.delete(key)
    this.map.set(key, entry)
  }
}
