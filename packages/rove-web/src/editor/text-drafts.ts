import type { DiskText } from "rove-bridge/protocol"
import { type Store, createStore } from "../store.ts"
import {
  type Draft,
  type DraftStorage,
  PREFIX,
  type Slot,
  type Stored,
  dropDone,
  dropProbe,
  isBroken,
  isDone,
  isFinished,
  namesOf,
  oldestFirst,
  readSlot,
  setDone,
  slotsIn,
} from "./drafts/draft-slots.ts"
import { type LastWords, MOST_MS, isIn, lastWords, putBack } from "./drafts/last-words.ts"
import { type LongDrafts, PATIENCE_MS } from "./drafts/long-drafts.ts"
import { smallRoom } from "./drafts/small-room.ts"
import { sentMark } from "./sent-text.ts"

export type { Draft, DraftStorage, Held } from "./drafts/draft-slots.ts"

const HINT = "rove.web.textLong"
const PROBE = "probe"
const WRITE_WITHIN_MS = 500
const WRITE_LONG_WITHIN_MS = 1500
const LONG_CHARS = 1024 * 1024
const RETRY_MS = 5000
const MOST_CHARS = 5 * 1024 * 1024

export type LoadNote = "older" | "unread" | "unchecked" | "missed"

export interface Drafts {
  look(): Promise<boolean>
  load(key: string): Promise<LoadNote | undefined> | undefined
  take(key: string, disk?: DiskText | null): Draft | undefined
  missed(key: string): readonly LastWords[]
  forgetMissed(key: string): void
  has(key: string): boolean
  mayRestore(key: string): Promise<"yes" | "touched" | "unmarked">
  set(key: string, draft: Draft, disk?: string): void
  delete(key: string): void
  move(from: string, to: string): void
  leave(key: string): void
  flush(atOnce?: boolean, tryHere?: boolean): void
  leaving(on: boolean): void
  fitsHere(): boolean
  atRisk(): boolean
  readonly unstored: Store<ReadonlySet<string>>
}

export type Earlier = Record<string, Slot>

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
  const bases = new Map<string, string | undefined>()
  const lasts = lastWords(storage)
  const ours = new Map<string, Slot & { readonly draft?: Draft }>()
  let leaveBy: number | undefined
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
    const next =
      Math.max(...slotsOf(key).map(atOf), ...lasts.of(key).map(({ at }) => at), given.get(key) ?? -1) + 1 || Date.now()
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
  const settled = (key: string, at = Number.POSITIVE_INFINITY) => {
    const last = ours.get(key)
    if (!last || last.at >= at) return
    lasts.drop(last.slot)
    ours.delete(key)
  }
  const keepLast = (key: string, draft: Draft, by: number) => {
    const before = ours.get(key)
    if (draft.text.length <= LONG_CHARS || before?.draft === draft) return
    const mark = { slot: at(key), at: nextAt(key), draft }
    if (lasts.keep(mark, overOf(key), draft, bases.get(key), by - performance.now())) {
      if (before && before.slot !== mark.slot) lasts.drop(before.slot)
      ours.set(key, mark)
    } else if (before?.slot === mark.slot) ours.delete(key)
  }
  const lastFor = (key: string, disk: DiskText, from?: Stored & Slot) => {
    let next: (LastWords & { readonly text?: string }) | undefined
    for (const last of unsure.has(key) ? [] : lasts.of(key)) {
      const text = putBack(last, disk)
      const known = [disk.readOnly ? "" : disk.text, from?.text ?? ""]
      if (known.some((one) => isIn(last, one)) || (read(last.slot)?.at ?? -1) >= last.at) {
        lasts.drop(last.slot)
        continue
      }
      const follows = !from || [last, ...last.over].some(({ slot, at }) => slot === from.slot && at >= from.at)
      next ??= { ...last, text: follows ? text : undefined }
    }
    return next
  }
  const nowStored = (key: string, at: number) => {
    settled(key, at)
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
      nowStored(key, stored.at)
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
      nowStored(key, stored.at)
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
    nowStored(key, stored.at)
    waiting.delete(key)
    return true
  }
  const onTheWay = () => [...mine].filter(([key]) => waiting.has(key) || long?.busy(at(key)))
  const flush = (atOnce = false, tryHere = atOnce) => {
    clearTimeout(timer)
    due = Number.POSITIVE_INFINITY
    if (leaveBy !== undefined) for (const [key, draft] of onTheWay().reverse()) keepLast(key, draft, leaveBy)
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
  const load = async (key: string, shelf: LongDrafts): Promise<LoadNote | undefined> => {
    if (!(await look())) {
      if (storage?.getItem(HINT) !== "1" && lasts.of(key).length === 0) return undefined
      unsure.add(key)
      return "unchecked"
    }
    unsure.delete(key)
    let note: LoadNote | undefined = slotsOf(key).some((slot) => isBroken(storage, slot)) ? "unread" : undefined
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
    bases.delete(key)
    waiting.delete(key)
    onceStored.delete(key)
    failed(key, false)
    forget(key)
    found.delete(key)
  }
  const drafts: Drafts = {
    look,
    load: (key) => (long && !mine.has(key) ? load(key, long) : undefined),
    take(key, disk) {
      const open = mine.get(key)
      if (open) {
        const own = readOwn(key)
        return { ...open, held: open.held || (own?.text === open.text && own.held) }
      }
      const own = readOwn(key)
      const [slot = at(key), left] = own
        ? [read(at(key)) ? at(key) : earlier[key]?.slot, own]
        : (newestElsewhere(key) ?? [])
      if (own) found.set(key, own.over)
      else if (left) {
        found.set(key, [...left.over.map(({ slot, at }) => ({ slot, at })), { slot, at: left.at }])
        borrowed.set(key, { slot, at: left.at })
      }
      const last = disk ? lastFor(key, disk, left && { ...left, slot }) : undefined
      if (disk && last?.text !== undefined) {
        const { text, base, encoding } = last
        ours.set(key, { slot: last.slot, at: last.at })
        drafts.set(key, { text, base, encoding, held: left?.held || last.held || "restored" }, disk.text)
        return mine.get(key)
      }
      if (!left) return undefined
      const { at: _, over: __, ...draft } = left
      if (own) mine.set(key, draft)
      const again = !own || (long !== null && earlier[key]?.long === true)
      return { ...draft, held: draft.held || unsure.has(key) || (again && "restored") }
    },
    missed: (key) =>
      unsure.has(key) ? [] : lasts.of(key).filter(({ slot, at }) => slot !== ours.get(key)?.slot && atOf(slot) < at),
    forgetMissed(key) {
      for (const { slot } of drafts.missed(key)) lasts.drop(slot)
    },
    has: (key) => mine.has(key) || readOwn(key) !== undefined || elsewhere(key).length > 0 || lasts.of(key).length > 0,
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
    set(key, draft, disk) {
      mine.delete(key)
      mine.set(key, draft)
      bases.set(key, disk)
      waiting.add(key)
      flushWithin(fails(key) ? RETRY_MS : draft.text.length > LONG_CHARS ? WRITE_LONG_WITHIN_MS : WRITE_WITHIN_MS)
    },
    delete(key) {
      const over = overOf(key)
      settled(key)
      close(key)
      erase(key, over)
    },
    move(from, to) {
      if (from === to) return
      const under = (slot: string) => `${PREFIX}${namesOf(slot)[0]} ${to}`
      for (const { slot } of lasts.of(from)) lasts.move(slot, under(slot))
      const last = ours.get(from)
      if (last) ours.set(to, { ...last, slot: under(last.slot) })
      ours.delete(from)
      const kept = !mine.has(from) && !readOwn(from) && !newestElsewhere(from) ? drafts.load(from) : undefined
      if (kept && elsewhere(from).length > 0)
        return void kept.then(() => newestElsewhere(from) && drafts.move(from, to))
      const draft = drafts.take(from)
      if (!draft) return
      const over = overOf(from)
      drafts.set(to, draft, bases.get(from))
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
    leaving(on) {
      leaveBy = on ? performance.now() + MOST_MS : undefined
    },
    fitsHere: () => unstored.get().size === 0 && small.takes(onTheWay(), at, LONG_CHARS, tooLong),
    unstored,
  }
  return drafts
}
