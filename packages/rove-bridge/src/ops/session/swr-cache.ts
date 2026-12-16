export interface SwrCacheOptions {
  readonly maxEntries: number
  readonly freshMs: number
  readonly staleMs?: number
  readonly now?: () => number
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

  constructor(opts: SwrCacheOptions) {
    this.maxEntries = opts.maxEntries
    this.freshMs = opts.freshMs
    this.staleMs = opts.staleMs ?? Number.POSITIVE_INFINITY
    this.now = opts.now ?? Date.now
  }

  getFresh(key: K): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (this.now() - hit.at >= this.freshMs) return undefined
    this.touch(key, hit)
    return hit.value
  }

  get(
    key: K,
    load: () => Promise<V>,
    opts?: { readonly fresh?: boolean; readonly shouldCache?: (value: V) => boolean },
  ): Promise<V> {
    const now = this.now()
    const hit = this.map.get(key)
    const forceFresh = opts?.fresh === true
    if (!forceFresh && hit) {
      const age = now - hit.at
      if (age < this.freshMs) {
        this.touch(key, hit)
        return Promise.resolve(hit.value)
      }
      if (age < this.staleMs) {
        this.touch(key, hit)
        if (!this.inflight.has(key)) void this.runLoad(key, load, opts?.shouldCache).catch(() => {})
        return Promise.resolve(hit.value)
      }
    }
    const existing = this.inflight.get(key)
    if (existing && !forceFresh) return existing
    return this.runLoad(key, load, opts?.shouldCache)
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

  private runLoad(key: K, load: () => Promise<V>, shouldCache?: (value: V) => boolean): Promise<V> {
    const work = load().then((value) => {
      if (!shouldCache || shouldCache(value)) this.set(key, value)
      return value
    })
    this.inflight.set(key, work)
    const cleanup = (): void => {
      if (this.inflight.get(key) === work) this.inflight.delete(key)
    }
    work.then(cleanup, cleanup)
    return work
  }

  private touch(key: K, entry: Entry<V>): void {
    this.map.delete(key)
    this.map.set(key, entry)
  }
}
