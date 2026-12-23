const PREFIX = "rove.web.textDraft "
const WINDOW = "rove.web.textWindow"
const WRITE_AFTER_MS = 1000

export interface Draft {
  readonly text: string
  readonly base: string | null
  readonly held: boolean
}

interface Slot {
  readonly slot: string
  readonly at: number
}

interface Stored extends Draft {
  readonly at: number
  readonly over: readonly Slot[]
}

export interface Drafts {
  take(key: string): Draft | undefined
  has(key: string): boolean
  set(key: string, draft: Draft): void
  delete(key: string): void
  move(from: string, to: string): void
  leave(key: string): void
  flush(): void
  unstored(): boolean
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">

export function textDrafts(storage: DraftStorage | null, owner: string): Drafts {
  const mine = new Map<string, Draft>()
  const found = new Map<string, readonly Slot[]>()
  const waiting = new Set<string>()
  const failed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const at = (key: string) => `${PREFIX}${owner} ${key}`

  const read = (slot: string): Stored | undefined => {
    try {
      const draft = JSON.parse(storage?.getItem(slot) ?? "null") as Partial<Stored> | null
      if (typeof draft?.text !== "string") return undefined
      const { text, base = null, held, over = [] } = draft
      return { text, base, held: held === true, at: draft.at ?? text.length, over }
    } catch {
      return undefined
    }
  }
  const newestElsewhere = (key: string): readonly [string, Stored] | undefined => {
    let best: readonly [string, Stored] | undefined
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      if (!slot?.startsWith(PREFIX)) continue
      const rest = slot.slice(PREFIX.length)
      const draft = rest.slice(rest.indexOf(" ") + 1) === key ? read(slot) : undefined
      if (draft && (!best || draft.at > best[1].at)) best = [slot, draft]
    }
    return best
  }
  const flush = () => {
    clearTimeout(timer)
    for (const [key, draft] of mine) {
      try {
        if (!storage) throw new Error("this browser keeps nothing")
        if (!waiting.has(key) && storage.getItem(at(key)) !== null) continue
        const stored: Stored = { ...draft, at: Date.now(), over: found.get(key) ?? [] }
        storage.setItem(at(key), JSON.stringify(stored))
        failed.delete(key)
      } catch {
        failed.add(key)
      }
    }
    waiting.clear()
  }
  const drafts: Drafts = {
    take(key) {
      const open = mine.get(key)
      if (open) return open
      const own = read(at(key))
      if (own) {
        const { text, base, held, over } = own
        mine.set(key, { text, base, held })
        found.set(key, over)
        return { text, base, held }
      }
      const [slot, left] = newestElsewhere(key) ?? []
      if (!slot || !left) return undefined
      found.set(key, [...left.over, { slot, at: left.at }])
      return { text: left.text, base: left.base, held: true }
    },
    has: (key) => mine.has(key) || read(at(key)) !== undefined || newestElsewhere(key) !== undefined,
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
      const over = found.get(key) ?? []
      found.delete(key)
      try {
        storage?.removeItem(at(key))
        for (const { slot, at } of over) if (read(slot)?.at === at) storage?.removeItem(slot)
      } catch {}
    },
    move(from, to) {
      const draft = drafts.take(from)
      if (!draft) return
      drafts.delete(from)
      drafts.set(to, draft)
    },
    leave(key) {
      flush()
      if (failed.has(key)) return
      mine.delete(key)
      found.delete(key)
    },
    flush,
    unstored: () => failed.size > 0,
  }
  return drafts
}

function windowName(): { readonly owner: string; readonly keep: (away: boolean) => void } {
  try {
    const owner = sessionStorage.getItem(WINDOW) ?? Math.random().toString(36).slice(2)
    const keep = (away: boolean) => {
      try {
        if (away) sessionStorage.setItem(WINDOW, owner)
        else sessionStorage.removeItem(WINDOW)
      } catch {}
    }
    return { owner, keep }
  } catch {
    return { owner: "page", keep: () => {} }
  }
}

function browserDrafts(): Drafts {
  let storage: Storage | null = null
  try {
    storage = localStorage
  } catch {}
  const { owner, keep } = windowName()
  const drafts = textDrafts(storage, owner)
  if (typeof addEventListener === "function" && typeof document !== "undefined") {
    keep(document.visibilityState === "hidden")
    addEventListener("pageshow", () => keep(document.visibilityState === "hidden"))
    addEventListener("pagehide", () => {
      keep(true)
      drafts.flush()
    })
    addEventListener("visibilitychange", () => {
      keep(document.visibilityState === "hidden")
      drafts.flush()
    })
    addEventListener("beforeunload", (e) => {
      drafts.flush()
      if (drafts.unstored()) e.preventDefault()
    })
  }
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
