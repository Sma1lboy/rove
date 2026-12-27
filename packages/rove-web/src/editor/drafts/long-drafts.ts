import { type DraftShelf, type Putting, type ShelfList, type ShelfMark, draftShelf } from "./draft-shelf.ts"
import { type Stored, parseStored } from "./draft-slots.ts"

export const PATIENCE_MS = 3000
const DAY_MS = 24 * 60 * 60 * 1000
export const DONE_KEPT_MS = 7 * DAY_MS
const LEFT_KEPT_MS = 30 * DAY_MS

interface Job {
  readonly putting: Putting
  readonly atOnce: boolean
}

export interface LongDrafts {
  look(isOurs: (slot: string) => boolean): Promise<boolean>
  slots(): readonly string[]
  at(slot: string): number | undefined
  count(slot: string): number
  isDone(slot: string, at: number): boolean
  peek(slot: string): Stored | undefined
  fetch(slot: string): Promise<"whole" | "older" | "broken">
  busy(slot: string): Job | undefined
  put(slot: string, stored: Stored, atOnce: boolean): Promise<"stored" | "failed" | "stopped">
  cancel(slot: string): void
  drop(slot: string): void
  done(slot: string, at: number): void
  canMark(slot: string): Promise<boolean>
  onLost(run: () => void): void
}

function patient<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("no answer")), PATIENCE_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

export function longDrafts(shelf: DraftShelf): LongDrafts {
  let ats = new Map<string, readonly number[]>()
  let marks = new Map<string, ShelfMark>()
  let swept = false
  const written = new Set<string>()
  const broken = new Set<string>()
  const texts = new Map<string, Stored>()
  const jobs = new Map<string, Job>()
  const quiet = (work: Promise<void>) => void work.catch(() => {})

  const take = ({ drafts, marks: listed }: ShelfList) => {
    const next = new Map([...ats].filter(([slot]) => written.has(slot)))
    for (const [slot, at] of drafts)
      if (!written.has(slot) && !broken.has(`${slot} ${at}`))
        next.set(
          slot,
          [...(next.get(slot) ?? []), at].sort((a, b) => a - b),
        )
    ats = next
    marks = new Map([...listed, ...[...marks].filter(([slot]) => written.has(slot))])
  }
  const sweep = (isOurs: (slot: string) => boolean) => {
    if (swept) return
    swept = true
    for (const slot of ats.keys()) {
      const mark = marks.get(slot)
      if (written.has(slot) || isOurs(slot)) continue
      if (!mark) quiet(shelf.mark(slot, { seen: Date.now() }))
      else if (Date.now() - mark.seen > (long.isDone(slot, long.at(slot) ?? 0) ? DONE_KEPT_MS : LEFT_KEPT_MS))
        long.drop(slot)
    }
  }
  const long: LongDrafts = {
    async look(isOurs) {
      try {
        take(await patient(shelf.list()))
        sweep(isOurs)
        return true
      } catch {
        return false
      }
    },
    slots: () => [...ats.keys()],
    at: (slot) => ats.get(slot)?.at(-1),
    count: (slot) => ats.get(slot)?.length ?? 0,
    isDone: (slot, at) => at <= (marks.get(slot)?.done ?? -1),
    peek: (slot) => (texts.get(slot)?.at === long.at(slot) ? texts.get(slot) : undefined),
    async fetch(slot) {
      if (long.peek(slot)) return "whole"
      const skipped: { readonly at: number; readonly gone: boolean }[] = []
      for (const at of [...(ats.get(slot) ?? [])].reverse()) {
        let draft: Stored | undefined
        let gone = true
        try {
          const got = await patient(shelf.get(slot, at))
          const head = got && parseStored(got.head, got.text)
          draft = head && { ...head, at, ...(got.sent === undefined ? {} : { sent: got.sent }) }
        } catch {
          gone = false
        }
        if (!draft) {
          skipped.push({ at, gone })
          continue
        }
        texts.set(slot, draft)
        for (const one of skipped) {
          broken.add(`${slot} ${one.at}`)
          if (one.gone) quiet(shelf.drop(slot, one.at))
        }
        ats.set(
          slot,
          (ats.get(slot) ?? []).filter((one) => one <= at),
        )
        quiet(shelf.mark(slot, { ...marks.get(slot), seen: Date.now() }))
        return skipped.length > 0 ? "older" : "whole"
      }
      return "broken"
    },
    busy: (slot) => jobs.get(slot),
    async put(slot, stored, atOnce) {
      const { text, sent, ...head } = stored
      const apart = typeof sent === "string" ? sent : undefined
      const putting = shelf.put(
        slot,
        stored.at,
        { head: JSON.stringify(apart === undefined ? { ...head, sent } : head), text, sent: apart },
        long.at(slot) ?? stored.at,
        atOnce,
      )
      const job = { putting, atOnce }
      long.cancel(slot)
      written.add(slot)
      jobs.set(slot, job)
      const ok = await putting.stored.then(
        () => true,
        () => false,
      )
      if (jobs.get(slot) !== job) return "stopped"
      jobs.delete(slot)
      if (!ok) return "failed"
      ats.set(slot, [...(ats.get(slot) ?? []), stored.at].slice(-2))
      texts.set(slot, stored)
      return "stored"
    },
    cancel(slot) {
      const job = jobs.get(slot)
      jobs.delete(slot)
      job?.putting.abort()
    },
    drop(slot) {
      long.cancel(slot)
      if (!written.has(slot) && !ats.has(slot)) return
      ats.delete(slot)
      texts.delete(slot)
      marks.delete(slot)
      quiet(shelf.drop(slot))
    },
    done(slot, at) {
      const mark = { seen: Date.now(), done: at }
      marks.set(slot, mark)
      quiet(shelf.mark(slot, mark))
    },
    canMark: (slot) =>
      patient(shelf.mark(slot, { seen: Date.now() })).then(
        () => true,
        () => false,
      ),
    onLost: (run) => shelf.onLost(run),
  }
  return long
}

export function browserLongDrafts(): LongDrafts | null {
  try {
    return typeof indexedDB === "undefined" ? null : longDrafts(draftShelf(indexedDB))
  } catch {
    return null
  }
}
