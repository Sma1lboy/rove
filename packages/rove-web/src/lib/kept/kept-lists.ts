import { createStore } from "../../store.ts"

type Lists<T> = Readonly<Record<string, readonly T[]>>

const MAX_KEYS = 50

function stored(storageKey: string): string | null {
  try {
    return localStorage.getItem(storageKey)
  } catch {
    return null
  }
}

function parsed<T>(text: string | null, isItem: (raw: unknown) => raw is T): Lists<T> {
  try {
    const raw: unknown = JSON.parse(text ?? "{}")
    if (!raw || typeof raw !== "object") return {}
    return Object.fromEntries(
      Object.entries(raw).flatMap(([key, list]) => {
        const items = Array.isArray(list) ? list.filter(isItem) : []
        return items.length > 0 ? [[key, items]] : []
      }),
    )
  } catch {
    return {}
  }
}

function write<T>(storageKey: string, lists: Lists<T>): void {
  try {
    const entries = Object.entries(lists).slice(-MAX_KEYS)
    if (entries.length === 0) localStorage.removeItem(storageKey)
    else localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)))
  } catch {}
}

export function keptLists<T extends { readonly id: string }>(storageKey: string, isItem: (raw: unknown) => raw is T) {
  let seen = stored(storageKey)
  const store = createStore<Lists<T>>(parsed(seen, isItem))
  const catchUp = () => {
    const now = stored(storageKey)
    if (now === seen) return
    seen = now
    store.set(parsed(now, isItem))
  }
  globalThis.addEventListener?.("storage", (event) => {
    const { key } = event as StorageEvent
    if (key === storageKey || key === null) catchUp()
  })
  return {
    store,
    nextId: (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    of: (key: string): readonly T[] => store.get()[key] ?? [],
    change(key: string, next: (list: readonly T[]) => readonly T[]): void {
      catchUp()
      const { [key]: before = [], ...rest } = store.get()
      const list = next(before)
      if (list === before) return
      const lists = list.length > 0 ? { ...rest, [key]: list } : rest
      store.set(lists)
      write(storageKey, lists)
      seen = stored(storageKey)
    },
  }
}
