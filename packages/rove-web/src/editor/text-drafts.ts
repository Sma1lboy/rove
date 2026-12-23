const PREFIX = "rove.web.textDraft "
const WINDOW = "rove.web.textWindow"
const WRITE_AFTER_MS = 1000

export interface Draft {
  readonly text: string
  readonly base: string | null
  readonly held: boolean
}

export interface Drafts {
  take(key: string): Draft | undefined
  has(key: string): boolean
  set(key: string, draft: Draft): void
  delete(key: string): void
  move(from: string, to: string): void
  flush(): void
  unstored(): boolean
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">

export function textDrafts(storage: DraftStorage | null, owner: string): Drafts {
  const mine = new Map<string, Draft>()
  const found = new Map<string, string>()
  const waiting = new Set<string>()
  const failed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const at = (key: string) => `${PREFIX}${owner} ${key}`

  const read = (slot: string): Draft | undefined => {
    try {
      const draft = JSON.parse(storage?.getItem(slot) ?? "null") as Partial<Draft> | null
      if (typeof draft?.text !== "string") return undefined
      return { text: draft.text, base: draft.base ?? null, held: draft.held === true }
    } catch {
      return undefined
    }
  }
  const elsewhere = (key: string): string | undefined => {
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      if (!slot?.startsWith(PREFIX)) continue
      const rest = slot.slice(PREFIX.length)
      if (rest.slice(rest.indexOf(" ") + 1) === key && read(slot)) return slot
    }
    return undefined
  }
  const flush = () => {
    clearTimeout(timer)
    for (const key of waiting) {
      try {
        storage?.setItem(at(key), JSON.stringify(mine.get(key)))
        failed.delete(key)
      } catch {
        failed.add(key)
      }
    }
    waiting.clear()
  }
  const drafts: Drafts = {
    take(key) {
      const own = mine.get(key) ?? read(at(key))
      if (own) {
        mine.set(key, own)
        return own
      }
      const slot = elsewhere(key)
      const draft = slot && read(slot)
      if (!draft) return undefined
      found.set(key, slot)
      return { ...draft, held: true }
    },
    has: (key) => mine.has(key) || read(at(key)) !== undefined,
    set(key, draft) {
      mine.set(key, draft)
      waiting.add(key)
      clearTimeout(timer)
      timer = setTimeout(flush, WRITE_AFTER_MS)
    },
    delete(key) {
      mine.delete(key)
      waiting.delete(key)
      failed.delete(key)
      const slot = found.get(key)
      found.delete(key)
      try {
        storage?.removeItem(at(key))
        if (slot) storage?.removeItem(slot)
      } catch {}
    },
    move(from, to) {
      const draft = mine.get(from)
      if (!draft) return
      drafts.delete(from)
      drafts.set(to, draft)
    },
    flush,
    unstored: () => failed.size > 0,
  }
  return drafts
}

function browserDrafts(): Drafts {
  let storage: Storage | null = null
  let owner = "page"
  try {
    storage = localStorage
    owner = sessionStorage.getItem(WINDOW) ?? Math.random().toString(36).slice(2)
    sessionStorage.setItem(WINDOW, owner)
  } catch {}
  const drafts = textDrafts(storage, owner)
  if (typeof addEventListener === "function") {
    addEventListener("pagehide", drafts.flush)
    addEventListener("visibilitychange", drafts.flush)
    addEventListener("beforeunload", (e) => {
      drafts.flush()
      if (drafts.unstored()) e.preventDefault()
    })
  }
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
