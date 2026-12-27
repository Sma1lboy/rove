import type { DiskText } from "rove-bridge/protocol"
import type { Sent } from "../sent-text.ts"

export const PREFIX = "rove.web.textDraft "
const DONE = "rove.web.textDone "

export type Held = boolean | "restored"

export interface Draft {
  readonly text: string
  readonly base: string | null
  readonly held: Held
  readonly sent?: Sent
  readonly encoding?: DiskText["encoding"]
  readonly kept?: string
}

export interface Slot {
  readonly slot: string
  readonly at: number
  readonly shared?: boolean
  readonly long?: boolean
}

export interface Stored extends Draft {
  readonly held: boolean
  readonly at: number
  readonly over: readonly Slot[]
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">

export function namesOf(slot: string): readonly [owner: string, key: string] {
  const rest = slot.slice(PREFIX.length)
  const end = rest.indexOf(" ")
  return [rest.slice(0, end), rest.slice(end + 1)]
}

export const slotsIn = (storage: DraftStorage | null): string[] =>
  Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i) ?? "").filter((slot) =>
    slot.startsWith(PREFIX),
  )

export function parseStored(json: string | null, text?: string): Stored | undefined {
  try {
    const draft = { ...(JSON.parse(json ?? "null") as Partial<Stored> | null), ...(text === undefined ? {} : { text }) }
    if (typeof draft.text !== "string") return undefined
    const { base = null, held, sent, encoding, kept, over = [] } = draft
    return {
      text: draft.text,
      base,
      held: held === true,
      sent,
      encoding,
      kept,
      at: draft.at ?? draft.text.length,
      over,
    }
  } catch {
    return undefined
  }
}

export function readSlot(storage: DraftStorage | null, slot: string): Stored | undefined {
  try {
    return parseStored(storage?.getItem(slot) ?? null)
  } catch {
    return undefined
  }
}

export function isBroken(storage: DraftStorage | null, slot: string): boolean {
  try {
    return Boolean(storage?.getItem(slot)) && readSlot(storage, slot) === undefined
  } catch {
    return false
  }
}

export const oldestFirst = (slots: readonly Slot[]) => [...slots].sort((a, b) => a.at - b.at).map(({ slot }) => slot)

export const isDone = (storage: DraftStorage | null, slot: string, at: number): boolean =>
  at <= Number(storage?.getItem(DONE + slot)?.split(" ")[0] ?? -1)

const OURS = " ours"

export const isFinished = (storage: DraftStorage | null, slot: string, at: number): boolean =>
  isDone(storage, slot, at) && storage?.getItem(DONE + slot)?.endsWith(OURS) === true

export const setDone = (storage: DraftStorage | null, slot: string, at: number, ours = false): void =>
  storage?.setItem(DONE + slot, `${at} ${Date.now()}${ours ? OURS : ""}`)

export const dropProbe = (storage: DraftStorage | null, slot: string): void => storage?.removeItem(DONE + slot)

export function dropDone(storage: DraftStorage | null, keptMs: number, except: readonly string[]): void {
  const mine = new Set(except)
  for (const key of Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i))) {
    if (!key?.startsWith(DONE)) continue
    const slot = key.slice(DONE.length)
    if (mine.has(slot)) continue
    const at = readSlot(storage, slot)?.at
    const [doneAt, when] = (storage?.getItem(key) ?? "").split(" ").map(Number)
    const done = at === undefined || at <= Number(doneAt)
    if (done && Date.now() - Number(when) < keptMs) continue
    if (done) storage?.removeItem(slot)
    storage?.removeItem(key)
  }
}

export const reach = (open: () => Storage): Storage | null => {
  try {
    return open()
  } catch {
    return null
  }
}
