import { readFileSync, rmSync } from "node:fs"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { headlessBase } from "./live.ts"

export interface FollowUp {
  readonly id: string
  readonly text: string
  readonly at?: number
  readonly hold?: true
  readonly unlisted?: true
}

export interface WaitingFollowUp extends FollowUp {
  readonly sending?: true
  readonly step?: true
  readonly taken?: true
}

export type FollowUpWhen = "turnEnd" | "now"

export interface MidTurn {
  readonly takes: (text: string) => boolean
  readonly give: (text: string, id: string) => Promise<boolean>
  readonly takeBack: (id: string) => Promise<boolean>
  readonly keeps: () => boolean
}

export type FollowUpNow = "now" | "sending" | "missing"
export type FollowUpCancel = { readonly ok: true } | { readonly ok: false; readonly reason: "not-found" | "sending" }

export interface FollowUpQueue {
  drain(): void
  waiting(): readonly WaitingFollowUp[]
  add(id: string, text: string, when?: FollowUpWhen): boolean
  keepUnread(id: string, text: string): boolean
  read(id: string): FollowUp | null
  release(id: string): void
  now(id: string): Promise<FollowUpNow>
  cancel(id: string): Promise<FollowUpCancel>
  unlock(): void
  stop(): void
}

export const followUpsPath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${headlessBase(taskId, tabId, homeDir)}.follow-ups`

function readKept(path: string): FollowUp[] {
  try {
    const kept = JSON.parse(readFileSync(path, "utf8")) as Partial<FollowUp>[]
    return kept.filter((item): item is FollowUp => typeof item?.id === "string" && typeof item.text === "string")
  } catch {
    return []
  }
}

function keep(path: string, waiting: readonly FollowUp[]): void {
  if (waiting.length === 0) rmSync(path, { force: true })
  else writeTextAtomicSync(path, JSON.stringify(waiting), OWNER_ONLY_FILE_MODE)
}

export const keptFollowUps = (path: string): FollowUp[] =>
  readKept(path)
    .filter((item) => !item.unlisted)
    .map(({ id, text }) => ({ id, text }))

export const keepsFollowUp = (path: string, id: string): boolean => readKept(path).some((item) => item.id === id)

export function takeFollowUp(path: string, id: string): boolean {
  const kept = readKept(path)
  const left = kept.filter((item) => item.id !== id)
  if (left.length === kept.length) return false
  keep(path, left)
  return true
}

export function followUps(
  busy: () => boolean,
  submit: (item: FollowUp) => void,
  interrupt: () => void,
  path: string | null = null,
  changed?: (waiting: readonly WaitingFollowUp[]) => void,
  midTurn?: MidTurn,
): FollowUpQueue {
  const waiting: FollowUp[] = path ? readKept(path) : []
  const known = new Set<string>(waiting.map((item) => item.id))
  const sending = new Set<string>()
  const given = new Set<string>()
  const taken = new Set<string>()
  let giving = false
  let stopped = false
  const view = (): readonly WaitingFollowUp[] =>
    waiting
      .filter((item) => !item.unlisted)
      .map(({ id, text, hold, at }) => ({
        id,
        text,
        ...(hold ? { hold } : {}),
        ...(sending.has(id) ? { sending: true as const } : {}),
        ...(given.has(id) ? { step: true as const } : {}),
        ...(taken.has(id) ? { taken: true as const, at } : {}),
      }))
  const tell = (): void => changed?.(view())
  const save = (): boolean => {
    try {
      if (path) keep(path, waiting)
      return true
    } catch {
      return false
    }
  }
  const take = (index: number): FollowUp | null => {
    const item = waiting[index]
    if (!item) return null
    waiting.splice(index, 1)
    sending.delete(item.id)
    given.delete(item.id)
    taken.delete(item.id)
    save()
    tell()
    return item
  }
  const at = (id: string): number => waiting.findIndex((item) => item.id === id)
  const giveNext = async (): Promise<void> => {
    if (!midTurn || giving) return
    giving = true
    let refused = false
    while (!stopped && !refused && busy() && sending.size === 0) {
      const next = waiting.find((item) => !given.has(item.id) && !item.hold)
      if (!next || !midTurn.takes(next.text)) break
      given.add(next.id)
      tell()
      refused = !(await midTurn.give(next.text, next.id))
      if (refused ? given.delete(next.id) : given.has(next.id) && midTurn.keeps() && taken.add(next.id)) tell()
    }
    giving = false
    if (!busy()) drain()
  }
  const drain = (): void => {
    if (stopped) return
    if (busy()) return void giveNext()
    const next = waiting[0]
    if (!next || given.size > 0) return
    take(0)
    submit(next)
    if (busy()) void giveNext()
  }
  const takeBack = async (id: string): Promise<boolean> => {
    if (!(await midTurn?.takeBack(id))) return false
    given.delete(id)
    return true
  }
  const now = async (id: string): Promise<FollowUpNow> => {
    const index = at(id)
    if (index < 0) return "missing"
    if (sending.has(id)) return "sending"
    if (index > 0) waiting.unshift(...waiting.splice(index, 1))
    if (!busy()) {
      drain()
      return "now"
    }
    sending.add(id)
    save()
    tell()
    await Promise.all([...given].map(takeBack))
    tell()
    if (at(id) >= 0 && busy()) interrupt()
    else drain()
    return "now"
  }
  const add = (id: string, text: string, when?: FollowUpWhen, unlisted = false): boolean => {
    if (known.has(id)) return true
    known.add(id)
    const how = { ...(when === "turnEnd" ? { hold: true as const } : {}), ...(unlisted ? { unlisted } : {}) }
    waiting.push({ id, text, at: Date.now(), ...how })
    const saved = save()
    if (when === "now") void now(id)
    else drain()
    tell()
    return saved
  }
  tell()
  return {
    drain,
    waiting: view,
    now,
    add: (id, text, when) => add(id, text, when),
    keepUnread(id, text): boolean {
      if (!busy() || !midTurn?.takes(text)) return false
      add(id, text, undefined, true)
      return true
    },
    read: (id) => take(at(id)),
    release(id): void {
      taken.delete(id)
      if (given.delete(id)) tell()
    },
    async cancel(id): Promise<FollowUpCancel> {
      if (at(id) < 0) return { ok: false, reason: "not-found" }
      if (sending.has(id) || (given.has(id) && !(await takeBack(id)))) return { ok: false, reason: "sending" }
      return take(at(id)) ? { ok: true } : { ok: false, reason: "not-found" }
    },
    unlock(): void {
      if (sending.size === 0) return
      sending.clear()
      tell()
    },
    stop(): void {
      stopped = true
    },
  }
}
