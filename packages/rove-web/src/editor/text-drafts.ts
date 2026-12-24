import type { DiskText } from "rove-bridge/protocol"
import { type Store, createStore } from "../store.ts"
import { type Sent, sentMark } from "./sent-text.ts"

const PREFIX = "rove.web.textDraft "
const WINDOW = "rove.web.textWindow"
const DONE = "rove.web.textDone "
const DONE_KEPT_MS = 7 * 24 * 60 * 60 * 1000
const WRITE_WITHIN_MS = 500
const WRITE_LONG_WITHIN_MS = 1500
const LONG_CHARS = 1024 * 1024
const RETRY_MS = 5000
const MOST_CHARS = 5 * 1024 * 1024

export type Held = boolean | "restored"

export interface Draft {
  readonly text: string
  readonly base: string | null
  readonly held: Held
  readonly sent?: Sent
  readonly encoding?: DiskText["encoding"]
  readonly kept?: string
}

interface Slot {
  readonly slot: string
  readonly at: number
  readonly shared?: boolean
}

interface Stored extends Draft {
  readonly held: boolean
  readonly at: number
  readonly over: readonly Slot[]
}

export interface Drafts {
  take(key: string): Draft | undefined
  has(key: string): boolean
  untouched(key: string): boolean
  set(key: string, draft: Draft): void
  delete(key: string): void
  move(from: string, to: string): void
  leave(key: string): void
  flush(): void
  readonly unstored: Store<ReadonlySet<string>>
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">

type Earlier = Record<string, Slot>

export function textDrafts(
  storage: DraftStorage | null,
  owner: string,
  earlier: Earlier = {},
  forgot: () => void = () => {},
): Drafts {
  const mine = new Map<string, Draft>()
  const found = new Map<string, readonly Slot[]>()
  const borrowed = new Map<string, Slot>()
  const waiting = new Set<string>()
  const unstored = createStore<ReadonlySet<string>>(new Set())
  const fails = (key: string) => unstored.get().has(key)
  const failed = (key: string, now: boolean) => {
    if (fails(key) === now) return
    const next = new Set(unstored.get())
    if (now) next.add(key)
    else next.delete(key)
    unstored.set(next)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Number.POSITIVE_INFINITY
  const flushWithin = (ms: number) => {
    const by = performance.now() + ms
    if (by >= due) return
    clearTimeout(timer)
    due = by
    timer = setTimeout(flush, ms)
  }
  const at = (key: string) => `${PREFIX}${owner} ${key}`

  const read = (slot: string) => readSlot(storage, slot)
  const readOwn = (key: string): Stored | undefined => {
    const own = read(at(key))
    if (own) return { ...own, held: own.held || isDone(storage, at(key), own.at) }
    const before = earlier[key]
    const left = before && read(before.slot)
    if (!left || left.at !== before.at) return undefined
    return { ...left, held: left.held || isDone(storage, before.slot, before.at), over: [...left.over, before] }
  }
  const newestElsewhere = (key: string): readonly [string, Stored] | undefined => {
    let best: readonly [string, Stored] | undefined
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      if (!slot?.startsWith(PREFIX)) continue
      const rest = slot.slice(PREFIX.length)
      const draft = rest.slice(rest.indexOf(" ") + 1) === key ? read(slot) : undefined
      if (draft && !isDone(storage, slot, draft.at) && (!best || draft.at > best[1].at)) best = [slot, draft]
    }
    return best
  }
  const forget = (key: string) => {
    if (!earlier[key]) return
    delete earlier[key]
    forgot()
  }
  const overOf = (key: string) =>
    (found.get(key) ?? readOwn(key)?.over ?? []).filter(({ slot, at }) => read(slot)?.at === at)
  const outdated = (except: string) => {
    const prefix = at("")
    const written = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i) ?? "")
      .filter((slot) => slot.startsWith(prefix))
      .map((slot) => slot.slice(prefix.length))
    return [...new Set([...written, ...Object.keys(earlier)])]
      .filter((key) => key !== except)
      .flatMap((key) => (read(at(key)) ?? read(earlier[key]?.slot ?? ""))?.over ?? [])
      .filter(({ slot, at, shared }) => shared !== undefined && read(slot)?.at === at)
  }
  const write = (key: string, text: string) => {
    if (!storage) throw new Error("this browser keeps nothing")
    const before = earlier[key]
    const replaced = before && !before.shared && read(before.slot)?.at === before.at ? before.slot : undefined
    const store = () => {
      try {
        storage.setItem(at(key), text)
        return true
      } catch {
        return false
      }
    }
    const cleared = new Map<string, string>()
    const storeInPlaceOf = (slots: readonly string[]) =>
      slots.some((slot) => {
        const old = storage.getItem(slot)
        if (old === null) return false
        cleared.set(slot, old)
        storage.removeItem(slot)
        return store()
      })
    if (!store() && !storeInPlaceOf(replaced ? [replaced] : [])) {
      const open = [...mine.keys()].flatMap((key) => [at(key), earlier[key]?.slot ?? ""])
      dropDone(storage, 0, open)
      if (!store() && !storeInPlaceOf(oldestFirst(overOf(key))) && !storeInPlaceOf(oldestFirst(outdated(key)))) {
        for (const [slot, old] of cleared)
          try {
            storage.setItem(slot, old)
          } catch {}
        throw new Error("no room")
      }
    }
    if (replaced) storage.removeItem(replaced)
    forget(key)
  }
  const flush = () => {
    clearTimeout(timer)
    due = Number.POSITIVE_INFINITY
    for (const [key, draft] of mine) {
      try {
        if (!storage || draft.text.length > MOST_CHARS) throw new Error("this browser has no room for it")
        if (waiting.has(key) || readOwn(key)?.text !== draft.text) {
          const stored: Stored = { ...draft, held: draft.held === true, at: Date.now(), over: overOf(key) }
          try {
            write(key, JSON.stringify(stored))
          } catch (err) {
            if (draft.sent === undefined) throw err
            write(key, JSON.stringify({ ...stored, sent: sentMark(draft.sent) }))
          }
        }
        failed(key, false)
      } catch {
        failed(key, true)
      }
    }
    waiting.clear()
    if (unstored.get().size > 0) flushWithin(RETRY_MS)
  }
  const drafts: Drafts = {
    take(key) {
      const open = mine.get(key)
      if (open) {
        const own = readOwn(key)
        return { ...open, held: open.held || (own?.text === open.text && own.held) }
      }
      const own = readOwn(key)
      if (own) {
        const { at: _, over, ...draft } = own
        mine.set(key, draft)
        found.set(key, over)
        return draft
      }
      const [slot, left] = newestElsewhere(key) ?? []
      if (!slot || !left) return undefined
      found.set(key, [...left.over.map(({ slot, at }) => ({ slot, at })), { slot, at: left.at }])
      borrowed.set(key, { slot, at: left.at })
      return {
        text: left.text,
        base: left.base,
        held: left.held || "restored",
        sent: left.sent,
        encoding: left.encoding,
        kept: left.kept,
      }
    },
    has: (key) => mine.has(key) || readOwn(key) !== undefined || newestElsewhere(key) !== undefined,
    untouched(key) {
      const from = borrowed.get(key)
      return !from || (read(from.slot)?.at === from.at && !isDone(storage, from.slot, from.at))
    },
    set(key, draft) {
      mine.set(key, draft)
      waiting.add(key)
      flushWithin(fails(key) ? RETRY_MS : draft.text.length > LONG_CHARS ? WRITE_LONG_WITHIN_MS : WRITE_WITHIN_MS)
    },
    delete(key) {
      const over = overOf(key)
      mine.delete(key)
      waiting.delete(key)
      failed(key, false)
      forget(key)
      found.delete(key)
      try {
        storage?.removeItem(at(key))
        for (const { slot, at, shared } of over)
          if (shared === false) storage?.removeItem(slot)
          else storage?.setItem(DONE + slot, `${at} ${Date.now()}`)
      } catch {}
    },
    move(from, to) {
      const draft = drafts.take(from)
      if (!draft || from === to) return
      drafts.set(to, draft)
      flush()
      drafts.delete(from)
      if (fails(to)) flush()
    },
    leave(key) {
      flush()
      if (fails(key)) return
      mine.delete(key)
      found.delete(key)
    },
    flush,
    unstored,
  }
  return drafts
}

const oldestFirst = (slots: readonly Slot[]) => [...slots].sort((a, b) => a.at - b.at).map(({ slot }) => slot)

function readSlot(storage: DraftStorage | null, slot: string): Stored | undefined {
  try {
    const draft = JSON.parse(storage?.getItem(slot) ?? "null") as Partial<Stored> | null
    if (typeof draft?.text !== "string") return undefined
    const { text, base = null, held, sent, encoding, kept, over = [] } = draft
    return { text, base, held: held === true, sent, encoding, kept, at: draft.at ?? text.length, over }
  } catch {
    return undefined
  }
}

const isDone = (storage: DraftStorage | null, slot: string, at: number) =>
  storage?.getItem(DONE + slot)?.startsWith(`${at} `) === true

function dropDone(storage: DraftStorage | null, keptMs: number, except: readonly string[]): void {
  const mine = new Set(except)
  for (const key of Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i))) {
    if (!key?.startsWith(DONE)) continue
    const slot = key.slice(DONE.length)
    if (mine.has(slot)) continue
    const at = readSlot(storage, slot)?.at
    const done = at !== undefined && isDone(storage, slot, at)
    if (done && Date.now() - Number(storage?.getItem(key)?.split(" ")[1]) < keptMs) continue
    if (done) storage?.removeItem(slot)
    storage?.removeItem(key)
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
    const own = Object.values(earlier).map(({ slot }) => slot)
    dropDone(storage, DONE_KEPT_MS, own)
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
      if (drafts.unstored.get().size > 0) e.preventDefault()
    })
  }
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
