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

type Earlier = Record<string, Slot & { readonly shared: boolean }>

export function textDrafts(
  storage: DraftStorage | null,
  owner: string,
  earlier: Earlier = {},
  forgot: () => void = () => {},
): Drafts {
  const mine = new Map<string, Draft>()
  const found = new Map<string, readonly Slot[]>()
  const waiting = new Set<string>()
  const failed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const at = (key: string) => `${PREFIX}${owner} ${key}`

  const read = (slot: string) => readSlot(storage, slot)
  const readOwn = (key: string): Stored | undefined => {
    const own = read(at(key))
    if (own) return own
    const before = earlier[key]
    const left = before && read(before.slot)
    if (!left || left.at !== before.at) return undefined
    return before.shared ? left : { ...left, over: [...left.over, { slot: before.slot, at: before.at }] }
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
  const forget = (key: string) => {
    if (!earlier[key]) return
    delete earlier[key]
    forgot()
  }
  const write = (key: string, text: string) => {
    if (!storage) throw new Error("this browser keeps nothing")
    const before = earlier[key]
    const replaced = before && !before.shared && read(before.slot)?.at === before.at ? before.slot : undefined
    const kept = replaced && storage.getItem(replaced)
    try {
      storage.setItem(at(key), text)
    } catch (err) {
      if (!replaced || !kept) throw err
      storage.removeItem(replaced)
      try {
        storage.setItem(at(key), text)
      } catch (again) {
        storage.setItem(replaced, kept)
        throw again
      }
    }
    if (replaced) storage.removeItem(replaced)
    forget(key)
  }
  const flush = () => {
    clearTimeout(timer)
    for (const [key, draft] of mine) {
      try {
        if (!storage) throw new Error("this browser keeps nothing")
        if (waiting.has(key) || readOwn(key)?.text !== draft.text) {
          const stored: Stored = { ...draft, at: Date.now(), over: found.get(key) ?? [] }
          write(key, JSON.stringify(stored))
        }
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
      const own = readOwn(key)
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
      const before = earlier[key]
      const text = (mine.get(key) ?? readOwn(key))?.text
      const done = before && (!before.shared || read(before.slot)?.text === text)
      mine.delete(key)
      waiting.delete(key)
      failed.delete(key)
      const over = [...(found.get(key) ?? readOwn(key)?.over ?? []), ...(done ? [before] : [])]
      forget(key)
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

function readSlot(storage: DraftStorage | null, slot: string): Stored | undefined {
  try {
    const draft = JSON.parse(storage?.getItem(slot) ?? "null") as Partial<Stored> | null
    if (typeof draft?.text !== "string") return undefined
    const { text, base = null, held, over = [] } = draft
    return { text, base, held: held === true, at: draft.at ?? text.length, over }
  } catch {
    return undefined
  }
}

export function windowDrafts(tab: DraftStorage | null, storage: DraftStorage | null) {
  const owner = Math.random().toString(36).slice(2)
  const earlier: Earlier = {}
  try {
    const name = tab?.getItem(WINDOW)
    const last = (name?.startsWith("{") ? JSON.parse(name) : { owner: name }) as {
      owner?: string
      earlier?: Earlier
      left?: boolean
    }
    const shared = last.left !== true
    for (const [key, before] of Object.entries(last.earlier ?? {}))
      earlier[key] = { ...before, shared: shared || before.shared }
    const prefix = `${PREFIX}${last.owner} `
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      const draft = slot?.startsWith(prefix) ? readSlot(storage, slot) : undefined
      if (slot && draft) earlier[slot.slice(prefix.length)] = { slot, at: draft.at, shared }
    }
    for (const [key, { slot, at }] of Object.entries(earlier))
      if (readSlot(storage, slot)?.at !== at) delete earlier[key]
  } catch {}
  const claim = (left = false) => {
    try {
      tab?.setItem(WINDOW, JSON.stringify({ owner, earlier, left }))
    } catch {}
  }
  claim()
  return { drafts: textDrafts(storage, owner, earlier, claim), claim }
}

const reach = (open: () => Storage): Storage | null => {
  try {
    return open()
  } catch {
    return null
  }
}

function browserDrafts(): Drafts {
  const { drafts, claim } = windowDrafts(
    reach(() => sessionStorage),
    reach(() => localStorage),
  )
  if (typeof addEventListener === "function" && typeof document !== "undefined") {
    addEventListener("pageshow", () => claim())
    addEventListener("pagehide", () => {
      drafts.flush()
      claim(true)
    })
    addEventListener("visibilitychange", drafts.flush)
    addEventListener("beforeunload", (e) => {
      drafts.flush()
      if (drafts.unstored()) e.preventDefault()
    })
  }
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
