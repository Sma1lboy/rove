import { type Store, createStore } from "../store.ts"
import {
  type Draft,
  type DraftStorage,
  PREFIX,
  type Slot,
  type Stored,
  dropDone,
  dropProbe,
  isDone,
  isFinished,
  namesOf,
  reach,
  readSlot,
  setDone,
  slotsIn,
} from "./drafts/draft-slots.ts"
import { keepOnLeaving } from "./drafts/leaving.ts"
import { DONE_KEPT_MS, type LongDrafts, PATIENCE_MS, browserLongDrafts } from "./drafts/long-drafts.ts"
import { smallRoom } from "./drafts/small-room.ts"
import { sentMark } from "./sent-text.ts"

export type { Draft, DraftStorage, Held } from "./drafts/draft-slots.ts"

const WINDOW = "rove.web.textWindow"
const HINT = "rove.web.textLong"
const PROBE = "probe"
const WRITE_WITHIN_MS = 500
const WRITE_LONG_WITHIN_MS = 1500
const LONG_CHARS = 1024 * 1024
const RETRY_MS = 5000
const MOST_CHARS = 5 * 1024 * 1024

export type LoadNote = "older" | "unread" | "unchecked"

export interface Drafts {
  look(): Promise<boolean>
  load(key: string): Promise<LoadNote | undefined> | undefined
  take(key: string): Draft | undefined
  has(key: string): boolean
  mayRestore(key: string): Promise<"yes" | "touched" | "unmarked">
  set(key: string, draft: Draft): void
  delete(key: string): void
  move(from: string, to: string): void
  leave(key: string): void
  flush(atOnce?: boolean, tryHere?: boolean): void
  fitsHere(): boolean
  atRisk(): boolean
  readonly unstored: Store<ReadonlySet<string>>
}

type Earlier = Record<string, Slot>

export function textDrafts(
  storage: DraftStorage | null,
  owner: string,
  earlier: Earlier = {},
  forgot: () => void = () => {},
  long: LongDrafts | null = null,
  lastOwner?: { readonly name: string; readonly shared: boolean },
): Drafts {
  const mine = new Map<string, Draft>()
  const found = new Map<string, readonly Slot[]>()
  const borrowed = new Map<string, Slot>()
  const waiting = new Set<string>()
  const unsure = new Set<string>()
  const onceStored = new Map<string, () => void>()
  let tooLong = Number.POSITIVE_INFINITY
  let looked = false
  const small = smallRoom(storage)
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
    timer = setTimeout(() => flush(), ms)
  }
  const at = (key: string) => `${PREFIX}${owner} ${key}`

  let lastWritten: { readonly slot: string; readonly json: string; readonly stored: Stored } | undefined
  const readHere = (slot: string): Stored | undefined =>
    lastWritten?.slot === slot && storage?.getItem(slot) === lastWritten.json
      ? lastWritten.stored
      : readSlot(storage, slot)
  const read = (slot: string): Stored | undefined => {
    const here = readHere(slot)
    const there = long?.peek(slot)
    return there && !(here && here.at > there.at) ? there : here
  }
  const atOf = (slot: string): number => Math.max(readHere(slot)?.at ?? -1, long?.at(slot) ?? -1)
  const handled = (slot: string, at: number) => isDone(storage, slot, at) || long?.isDone(slot, at) === true
  const slotsOf = (key: string): string[] =>
    [...new Set([...slotsIn(storage), ...(long?.slots() ?? [])])].filter((slot) => namesOf(slot)[1] === key)
  const given = new Map<string, number>()
  const nextAt = (key: string): number => {
    const next = Math.max(...slotsOf(key).map(atOf), given.get(key) ?? -1) + 1 || Date.now()
    given.set(key, next)
    return next
  }
  const readOwn = (key: string): Stored | undefined => {
    const own = read(at(key))
    if (own) return { ...own, held: own.held || handled(at(key), own.at) }
    const before = earlier[key]
    const left = before && read(before.slot)
    if (!left || left.at !== before.at) return undefined
    return { ...left, held: left.held || handled(before.slot, before.at), over: [...left.over, before] }
  }
  const elsewhere = (key: string): Slot[] =>
    slotsOf(key)
      .map((slot) => ({ slot, at: atOf(slot) }))
      .filter(({ slot, at }) => at >= 0 && !handled(slot, at))
      .sort((a, b) => b.at - a.at)
  const newestElsewhere = (key: string): readonly [string, Stored] | undefined => {
    for (const { slot, at } of elsewhere(key)) {
      const draft = read(slot)
      if (draft?.at === at) return [slot, draft]
    }
    return undefined
  }
  const forget = (key: string) => {
    if (!earlier[key]) return
    delete earlier[key]
    forgot()
  }
  const overOf = (key: string) =>
    (found.get(key) ?? readOwn(key)?.over ?? []).filter(({ slot, at }) => atOf(slot) === at)
  const outdated = (except: string) => {
    const prefix = at("")
    const written = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i) ?? "")
      .filter((slot) => slot.startsWith(prefix))
      .map((slot) => slot.slice(prefix.length))
    return [...new Set([...written, ...Object.keys(earlier)])]
      .filter((key) => key !== except)
      .flatMap((key) => (read(at(key)) ?? read(earlier[key]?.slot ?? ""))?.over ?? [])
      .filter(({ slot, at, shared }) => shared !== undefined && atOf(slot) === at)
  }
  const remove = (slot: string) => {
    try {
      storage?.removeItem(slot)
    } catch {}
    long?.drop(slot)
  }
  const handle = (slot: string, at: number) => {
    if (!long || long.at(slot) !== undefined) long?.done(slot, at)
    try {
      setDone(storage, slot, at)
    } catch {
      long?.done(slot, at)
      const left = readSlot(storage, slot)
      try {
        if (left?.at === at) storage?.setItem(slot, JSON.stringify({ ...left, held: true, over: [] }))
      } catch {}
    }
  }
  const erase = (key: string, over: readonly Slot[]) => {
    const far = long?.at(at(key))
    try {
      if (far !== undefined) setDone(storage, at(key), far, true)
    } catch {}
    remove(at(key))
    for (const { slot, at, shared } of over) {
      if (shared === false) remove(slot)
      else handle(slot, at)
    }
  }
  const write = (key: string, text: string) => {
    if (!storage) throw new Error("this browser keeps nothing")
    const before = earlier[key]
    const replaced = before && !before.shared && atOf(before.slot) === before.at ? before.slot : undefined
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
    if (replaced) remove(replaced)
    forget(key)
  }
  const nowStored = (key: string) => {
    failed(key, false)
    onceStored.get(key)?.()
    onceStored.delete(key)
  }
  const keepHere = (key: string, stored: Stored, atOnce: boolean): boolean => {
    const { length } = stored.text
    if (!storage || length > MOST_CHARS || (long && (length >= tooLong || (!atOnce && length > LONG_CHARS))))
      return false
    try {
      try {
        const json = JSON.stringify(stored)
        write(key, json)
        lastWritten = { slot: at(key), json, stored }
      } catch (err) {
        if (stored.sent === undefined) throw err
        write(key, JSON.stringify({ ...stored, sent: sentMark(stored.sent) }))
      }
      return true
    } catch {
      tooLong = length
      return false
    }
  }
  const keepLong = async (key: string, stored: Stored, shelf: LongDrafts, atOnce: boolean) => {
    const slot = at(key)
    const before = earlier[key]
    const fallBack = (): boolean => {
      tooLong = Number.POSITIVE_INFINITY
      if (!keepHere(key, stored, true)) return false
      nowStored(key)
      return true
    }
    const late = setTimeout(() => {
      if (!mine.has(key) || !shelf.busy(slot)) return
      if (!fallBack()) return failed(key, true)
      shelf.cancel(slot)
      if (waiting.has(key)) flushWithin(WRITE_LONG_WITHIN_MS)
    }, PATIENCE_MS)
    const result = await shelf.put(slot, stored, atOnce)
    clearTimeout(late)
    if (result === "stopped") return
    if (result === "stored") {
      if (before && earlier[key] === before) {
        if (!before.shared && atOf(before.slot) === before.at) remove(before.slot)
        forget(key)
      }
      try {
        if (shelf.count(slot) > 1 && (readSlot(storage, slot)?.at ?? stored.at) < stored.at) storage?.removeItem(slot)
        storage?.setItem(HINT, "1")
      } catch {}
      nowStored(key)
    }
    if (!mine.has(key)) return
    const lost = result === "failed" && !fallBack()
    if (lost) {
      failed(key, true)
      waiting.add(key)
    }
    if (waiting.has(key)) flushWithin(lost ? RETRY_MS : WRITE_LONG_WITHIN_MS)
  }
  const newest = (key: string, draft: Draft): Stored => {
    return { ...draft, held: draft.held === true, at: nextAt(key), over: overOf(key) }
  }
  const takeHere = (key: string, stored: Stored, atOnce: boolean): boolean => {
    if (!keepHere(key, stored, atOnce)) return false
    long?.cancel(at(key))
    nowStored(key)
    waiting.delete(key)
    return true
  }
  const onTheWay = () => [...mine].filter(([key]) => waiting.has(key) || long?.busy(at(key)))
  const flush = (atOnce = false, tryHere = atOnce) => {
    clearTimeout(timer)
    due = Number.POSITIVE_INFINITY
    if (tryHere) for (const [key, draft] of onTheWay()) takeHere(key, newest(key, draft), true)
    for (const [key, draft] of mine) {
      const job = long?.busy(at(key))
      const hurry = job !== undefined && atOnce && !job.atOnce
      if (!hurry && !waiting.has(key) && (job || readOwn(key)?.text === draft.text)) {
        if (!job) failed(key, false)
        continue
      }
      const stored = newest(key, draft)
      if (takeHere(key, stored, tryHere)) continue
      if (!long) failed(key, true)
      else if (job && !hurry) continue
      else void keepLong(key, stored, long, atOnce)
      if (!atOnce) small.learn(key, stored.text)
      waiting.delete(key)
    }
    if (unstored.get().size > 0) flushWithin(RETRY_MS)
  }
  const isOurs = (slot: string) =>
    namesOf(slot)[0] === lastOwner?.name || Object.values(earlier).some((one) => one.slot === slot)
  const look = async (): Promise<boolean> => {
    if (!long) return true
    if (!(await long.look(isOurs))) return false
    if (looked) return true
    looked = true
    for (const [key, { slot, at, long: kept }] of Object.entries(earlier))
      if (kept && atOf(slot) !== at) delete earlier[key]
    for (const slot of long.slots()) {
      const [name, key] = namesOf(slot)
      if (isFinished(storage, slot, atOf(slot))) {
        remove(slot)
        continue
      }
      if (name !== lastOwner?.name || mine.has(key) || (earlier[key]?.slot === slot && earlier[key].at >= atOf(slot)))
        continue
      earlier[key] = { slot, at: atOf(slot), shared: lastOwner.shared, long: true }
    }
    forgot()
    return true
  }
  const isBroken = (slot: string) => {
    try {
      return Boolean(storage?.getItem(slot)) && readSlot(storage, slot) === undefined
    } catch {
      return false
    }
  }
  const load = async (key: string, shelf: LongDrafts): Promise<LoadNote | undefined> => {
    if (!(await look())) {
      if (storage?.getItem(HINT) !== "1") return undefined
      unsure.add(key)
      return "unchecked"
    }
    unsure.delete(key)
    let note: LoadNote | undefined = slotsOf(key).some(isBroken) ? "unread" : undefined
    const own = [at(key), earlier[key]?.slot ?? ""].filter((slot) => atOf(slot) >= 0)
    for (const slot of new Set([...own, ...elsewhere(key).map(({ slot }) => slot)])) {
      const here = readSlot(storage, slot)
      if ((shelf.at(slot) ?? -1) <= (here?.at ?? -1)) return note && "older"
      const got = await shelf.fetch(slot)
      const before = earlier[key]
      if (before?.slot === slot) earlier[key] = { ...before, at: atOf(slot) }
      if (got !== "broken") return note || got === "older" ? "older" : undefined
      note = "unread"
    }
    return note
  }
  const close = (key: string) => {
    mine.delete(key)
    waiting.delete(key)
    onceStored.delete(key)
    failed(key, false)
    forget(key)
    found.delete(key)
  }
  const drafts: Drafts = {
    look,
    load: (key) => (long && !mine.has(key) ? load(key, long) : undefined),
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
        const again = long !== null && earlier[key]?.long === true
        return { ...draft, held: draft.held || unsure.has(key) || (again && "restored") }
      }
      const [slot, left] = newestElsewhere(key) ?? []
      if (!slot || !left) return undefined
      found.set(key, [...left.over.map(({ slot, at }) => ({ slot, at })), { slot, at: left.at }])
      borrowed.set(key, { slot, at: left.at })
      return {
        text: left.text,
        base: left.base,
        held: left.held || unsure.has(key) || "restored",
        sent: left.sent,
        encoding: left.encoding,
        kept: left.kept,
      }
    },
    has: (key) => mine.has(key) || readOwn(key) !== undefined || elsewhere(key).length > 0,
    async mayRestore(key) {
      const from = borrowed.get(key)
      const known = await look()
      if (from && !(known && atOf(from.slot) === from.at && !handled(from.slot, from.at))) return "touched"
      const slot = `${PREFIX}${PROBE} ${from?.slot ?? at(key)}`
      try {
        setDone(storage, slot, Date.now())
        dropProbe(storage, slot)
        return "yes"
      } catch {
        return (await long?.canMark(PROBE)) ? "yes" : "unmarked"
      }
    },
    set(key, draft) {
      mine.set(key, draft)
      waiting.add(key)
      flushWithin(fails(key) ? RETRY_MS : draft.text.length > LONG_CHARS ? WRITE_LONG_WITHIN_MS : WRITE_WITHIN_MS)
    },
    delete(key) {
      const over = overOf(key)
      close(key)
      erase(key, over)
    },
    move(from, to) {
      if (from === to) return
      const kept = !mine.has(from) && !readOwn(from) && !newestElsewhere(from) ? drafts.load(from) : undefined
      if (kept && elsewhere(from).length > 0)
        return void kept.then(() => newestElsewhere(from) && drafts.move(from, to))
      const draft = drafts.take(from)
      if (!draft) return
      const over = overOf(from)
      drafts.set(to, draft)
      flush()
      close(from)
      if (long?.busy(at(to))) {
        onceStored.set(to, () => erase(from, over))
        return
      }
      erase(from, over)
      if (fails(to)) flush()
    },
    leave(key) {
      flush()
      if (fails(key) || waiting.has(key) || long?.busy(at(key))) return
      mine.delete(key)
      found.delete(key)
    },
    atRisk: () =>
      unstored.get().size > 0 ||
      [...mine.keys()].some((key) => long?.busy(at(key)) !== undefined) ||
      [...waiting].reduce((chars, key) => chars + (mine.get(key)?.text.length ?? 0), 0) > LONG_CHARS,
    flush,
    fitsHere: () => unstored.get().size === 0 && small.takes(onTheWay(), at, LONG_CHARS, tooLong),
    unstored,
  }
  return drafts
}

const oldestFirst = (slots: readonly Slot[]) => [...slots].sort((a, b) => a.at - b.at).map(({ slot }) => slot)

export function windowDrafts(tab: DraftStorage | null, storage: DraftStorage | null, long: LongDrafts | null = null) {
  const owner = Math.random().toString(36).slice(2)
  const earlier: Earlier = {}
  let lastOwner: { name: string; shared: boolean } | undefined
  try {
    const name = tab?.getItem(WINDOW)
    const last = (name?.startsWith("{") ? JSON.parse(name) : { owner: name }) as {
      owner?: string
      earlier?: Earlier
      left?: boolean
    }
    const shared = last.left !== true
    if (last.owner) lastOwner = { name: last.owner, shared }
    for (const [key, before] of Object.entries(last.earlier ?? {}))
      earlier[key] = { ...before, shared: shared || before.shared }
    const prefix = `${PREFIX}${last.owner} `
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      const draft = slot?.startsWith(prefix) ? readSlot(storage, slot) : undefined
      if (slot && draft) earlier[slot.slice(prefix.length)] = { slot, at: draft.at, shared }
    }
    for (const [key, { slot, at, long: kept }] of Object.entries(earlier))
      if (!(kept && long) && readSlot(storage, slot)?.at !== at) delete earlier[key]
    const own = Object.values(earlier).map(({ slot }) => slot)
    dropDone(storage, DONE_KEPT_MS, own)
  } catch {}
  const claim = (left = false) => {
    try {
      tab?.setItem(WINDOW, JSON.stringify({ owner, earlier, left }))
    } catch {}
  }
  claim()
  return { drafts: textDrafts(storage, owner, earlier, claim, long, lastOwner), claim }
}

function browserDrafts(): Drafts {
  const { drafts, claim } = windowDrafts(
    reach(() => sessionStorage),
    reach(() => localStorage),
    browserLongDrafts(),
  )
  if (typeof addEventListener === "function" && typeof document !== "undefined")
    keepOnLeaving(drafts, claim, globalThis, () => document.visibilityState === "hidden")
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
