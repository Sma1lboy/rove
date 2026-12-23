import type { DraftStorage } from "../../src/editor/text-drafts.ts"

export function storage(room = Number.POSITIVE_INFINITY): DraftStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > room) throw new Error("QuotaExceededError")
      items.set(key, value)
    },
    removeItem: (key) => void items.delete(key),
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size
    },
  }
}
