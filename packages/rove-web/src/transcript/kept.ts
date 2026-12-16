const FLUSH_MS = 1000
const SHARD_FLUSH_MS = 1200

interface StoreCache {
  readonly entries: Map<string, unknown[]>
  readonly serialized: Map<string, string>
  readonly dirty: Map<string, number | undefined>
  readonly shards: Map<string, unknown>
  readonly shardSerialized: Map<string, string>
  readonly shardDirty: Set<string>
  readonly shardIndexes: Map<string, string[]>
  readonly indexDirty: Set<string>
  timer: ReturnType<typeof setTimeout> | null
}

const caches = new WeakMap<Storage, StoreCache>()
const activeCaches = new Set<{ storage: Storage; cache: StoreCache }>()
let lifecycleBound = false

function currentStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

function bindLifecycle(): void {
  if (lifecycleBound || typeof window === "undefined") return
  lifecycleBound = true
  const flushAll = () => {
    for (const item of activeCaches) flushCache(item.storage, item.cache)
  }
  window.addEventListener?.("pagehide", flushAll)
  if (typeof document !== "undefined") {
    document.addEventListener?.("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAll()
    })
  }
}

function cacheFor(storage: Storage): StoreCache {
  let cache = caches.get(storage)
  if (!cache) {
    cache = {
      entries: new Map(),
      serialized: new Map(),
      dirty: new Map(),
      shards: new Map(),
      shardSerialized: new Map(),
      shardDirty: new Set(),
      shardIndexes: new Map(),
      indexDirty: new Set(),
      timer: null,
    }
    caches.set(storage, cache)
    activeCaches.add({ storage, cache })
    bindLifecycle()
  }
  return cache
}

function writeRaw(storage: Storage, key: string, raw: string, prevMap: Map<string, string>): boolean {
  if (prevMap.get(key) === raw) return true
  try {
    storage.setItem(key, raw)
    prevMap.set(key, raw)
    return true
  } catch {
    return false
  }
}

function flushEntryKey(storage: Storage, cache: StoreCache, storageKey: string, maxChars?: number): void {
  const list = cache.entries.get(storageKey)
  if (!list) return
  const filtered =
    maxChars === undefined
      ? list
      : list.filter((item) => {
          try {
            return (JSON.stringify(item)?.length ?? 0) <= maxChars
          } catch {
            return false
          }
        })
  for (const candidate of [filtered, filtered.slice(0, 1)]) {
    let raw: string
    try {
      raw = JSON.stringify(candidate)
    } catch {
      continue
    }
    if (writeRaw(storage, storageKey, raw, cache.serialized)) return
  }
  try {
    storage.removeItem(storageKey)
    cache.serialized.delete(storageKey)
  } catch {}
}

function flushCache(storage: Storage, cache: StoreCache): void {
  if (cache.timer !== null) {
    clearTimeout(cache.timer)
    cache.timer = null
  }
  for (const [storageKey, maxChars] of cache.dirty) {
    flushEntryKey(storage, cache, storageKey, maxChars)
  }
  cache.dirty.clear()
  for (const shardKey of cache.shardDirty) {
    const value = cache.shards.get(shardKey)
    if (value === undefined) {
      try {
        storage.removeItem(shardKey)
      } catch {}
      cache.shardSerialized.delete(shardKey)
    } else {
      try {
        const raw = JSON.stringify(value)
        if (!writeRaw(storage, shardKey, raw, cache.shardSerialized)) {
          storage.removeItem(shardKey)
          cache.shardSerialized.delete(shardKey)
        }
      } catch {}
    }
  }
  cache.shardDirty.clear()
  for (const indexKey of cache.indexDirty) {
    const ids = cache.shardIndexes.get(indexKey) ?? []
    try {
      writeRaw(storage, indexKey, JSON.stringify(ids), cache.shardSerialized)
    } catch {}
  }
  cache.indexDirty.clear()
}

function scheduleFlush(storage: Storage, cache: StoreCache, delayMs: number): void {
  if (cache.timer !== null) return
  const run = () => {
    cache.timer = null
    flushCache(storage, cache)
  }
  cache.timer = setTimeout(() => {
    cache.timer = null
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 500 })
    else run()
  }, delayMs)
}

export function keptEntries<E>(storageKey: string): E[] {
  const storage = currentStorage()
  if (!storage) return []
  const cache = cacheFor(storage)
  const hit = cache.entries.get(storageKey)
  if (hit) return hit as E[]
  try {
    const raw = storage.getItem(storageKey)
    if (raw === null) {
      cache.entries.set(storageKey, [])
      return []
    }
    const kept = JSON.parse(raw) as E | E[] | null
    const list = Array.isArray(kept) ? kept : kept ? [kept] : []
    cache.entries.set(storageKey, list)
    cache.serialized.set(storageKey, raw)
    return list
  } catch {
    return []
  }
}

export function keepEntry<E>(
  storageKey: string,
  max: number,
  same: (entry: E) => boolean,
  entry: E | null,
  maxChars?: number,
): void {
  const storage = currentStorage()
  if (!storage) return
  const cache = cacheFor(storage)
  const others = keptEntries<E>(storageKey).filter((kept) => !same(kept))
  const next = entry ? [entry, ...others].slice(0, max) : others
  cache.entries.set(storageKey, next)
  cache.dirty.set(storageKey, maxChars)
  scheduleFlush(storage, cache, FLUSH_MS)
}

function readIndex(storage: Storage, cache: StoreCache, indexKey: string): string[] {
  const hit = cache.shardIndexes.get(indexKey)
  if (hit) return hit
  try {
    const raw = storage.getItem(indexKey)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    const ids = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
    cache.shardIndexes.set(indexKey, ids)
    if (raw !== null) cache.shardSerialized.set(indexKey, raw)
    return ids
  } catch {
    const ids: string[] = []
    cache.shardIndexes.set(indexKey, ids)
    return ids
  }
}

export function readSharded<E>(
  prefix: string,
  id: string,
  legacyKey?: string,
  legacyMatch?: (entry: E) => boolean,
): E | undefined {
  const storage = currentStorage()
  if (!storage) return undefined
  const cache = cacheFor(storage)
  const shardKey = `${prefix}.${id}`
  if (cache.shards.has(shardKey)) return cache.shards.get(shardKey) as E | undefined
  try {
    const raw = storage.getItem(shardKey)
    if (raw !== null) {
      const parsed = JSON.parse(raw) as E | E[]
      if (!Array.isArray(parsed)) {
        cache.shards.set(shardKey, parsed)
        cache.shardSerialized.set(shardKey, raw)
        return parsed
      }
      if (legacyMatch) return parsed.find(legacyMatch)
    }
  } catch {}
  if (legacyKey && legacyMatch) {
    return keptEntries<E>(legacyKey).find(legacyMatch)
  }
  return undefined
}

export function writeSharded<E>(prefix: string, id: string, max: number, entry: E | null): void {
  const storage = currentStorage()
  if (!storage) return
  const cache = cacheFor(storage)
  const shardKey = `${prefix}.${id}`
  const indexKey = `${prefix}.index`
  const current = readIndex(storage, cache, indexKey)
  const without = current.filter((item) => item !== id)
  if (entry === null) {
    cache.shards.set(shardKey, undefined)
    cache.shardDirty.add(shardKey)
    if (without.length !== current.length) {
      cache.shardIndexes.set(indexKey, without)
      cache.indexDirty.add(indexKey)
    }
    scheduleFlush(storage, cache, SHARD_FLUSH_MS)
    return
  }
  const nextIds = [id, ...without]
  const evicted = nextIds.slice(max)
  const keptIds = nextIds.slice(0, max)
  cache.shards.set(shardKey, entry)
  cache.shardDirty.add(shardKey)
  cache.shardIndexes.set(indexKey, keptIds)
  cache.indexDirty.add(indexKey)
  for (const old of evicted) {
    const oldKey = `${prefix}.${old}`
    cache.shards.set(oldKey, undefined)
    cache.shardDirty.add(oldKey)
  }
  scheduleFlush(storage, cache, SHARD_FLUSH_MS)
}
