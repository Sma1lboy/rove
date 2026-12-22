const WRITE_AFTER_MS = 1000

export interface KeptMap<T> {
  get(key: string): T | undefined
  set(key: string, value: T): void
  delete(key: string): void
  drop(prefix: string): void
  keys(): string[]
  clear(): void
}

function stored(name: string): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(name) ?? "{}")
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function keptMap<T>(name: string, max: number, valid: (value: unknown) => value is T): KeptMap<T> {
  const read = () => Object.entries(stored(name)).filter((entry): entry is [string, T] => valid(entry[1]))
  const kept = new Map<string, T>(read())
  const changed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  const trim = (map: Map<string, T>) => {
    for (const key of map.keys()) {
      if (map.size <= max) return
      map.delete(key)
    }
  }
  const write = () => {
    clearTimeout(timer)
    if (changed.size === 0) return
    const next = new Map<string, T>(read())
    for (const key of changed) next.delete(key)
    for (const [key, value] of kept) if (changed.has(key)) next.set(key, value)
    changed.clear()
    trim(next)
    try {
      localStorage.setItem(name, JSON.stringify(Object.fromEntries(next)))
    } catch {}
  }
  const touch = (key: string) => {
    changed.add(key)
    clearTimeout(timer)
    timer = setTimeout(write, WRITE_AFTER_MS)
  }
  if (typeof addEventListener === "function") {
    addEventListener("pagehide", write)
    addEventListener("visibilitychange", write)
  }
  return {
    get: (key) => kept.get(key),
    set(key, value) {
      kept.delete(key)
      kept.set(key, value)
      trim(kept)
      touch(key)
    },
    delete(key) {
      if (kept.delete(key)) touch(key)
    },
    drop(prefix) {
      for (const key of kept.keys()) {
        if (!key.startsWith(prefix)) continue
        kept.delete(key)
        touch(key)
      }
    },
    keys: () => [...kept.keys()],
    clear() {
      for (const key of kept.keys()) touch(key)
      kept.clear()
      write()
    },
  }
}
