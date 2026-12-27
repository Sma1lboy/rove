import { windowDrafts } from "../../src/editor/drafts/window-drafts.ts"
import type { Draft, DraftStorage } from "../../src/editor/text-drafts.ts"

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

export const draft = (text: string): Draft => ({ text, base: null, held: false })

export function windows() {
  const shared = storage()
  const load = (session: ReturnType<typeof storage>) => windowDrafts(session, shared).drafts
  const duplicate = (tab: ReturnType<typeof storage>) => {
    const copy = storage()
    for (let i = 0; i < tab.length; i++) copy.setItem(tab.key(i) as string, tab.getItem(tab.key(i) as string) as string)
    return copy
  }
  const write = (page: ReturnType<typeof load>, text: string) => {
    page.set("k", draft(text))
    page.flush()
  }
  return { shared, tab: storage(), load, duplicate, write }
}
