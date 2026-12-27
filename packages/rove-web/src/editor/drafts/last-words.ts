import type { DiskText } from "rove-bridge/protocol"
import { type Computer, currentComputer } from "../../machines/computers.ts"
import { signedOut } from "../../unsent/pages.ts"
import { type Draft, type DraftStorage, PREFIX, type Slot, namesOf, reach } from "./draft-slots.ts"

const LAST = "rove.web.textLast "
const STEP = 65_536
export const MOST_MS = 60
const MOST_WORDS = 64 * 1024
const SAMPLES = 4096
const KEPT_MS = 30 * 24 * 60 * 60_000

interface Change {
  readonly from: number
  readonly cut: number
  readonly words: string
}

export interface LastWords extends Change {
  readonly slot: string
  readonly at: number
  readonly seen: number
  readonly over: readonly Slot[]
  readonly base: string
  readonly encoding?: DiskText["encoding"]
  readonly held: boolean
  readonly was: number
  readonly chars: number
  readonly sum: number
}

function sumOf(text: string): number {
  let sum = 0
  const step = Math.max(1, Math.floor(text.length / SAMPLES))
  for (let i = 0; i < text.length; i += step) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0
  return sum
}

const splitsPair = (text: string, at: number) => /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(at - 1, at + 1))

export function changeOf(before: string, now: string, mostMs: number): Change | undefined {
  const end = performance.now() + mostMs
  const shorter = Math.min(before.length, now.length)
  let from = 0
  while (from < shorter && before.slice(from, from + STEP) === now.slice(from, from + STEP)) {
    if (performance.now() > end) return undefined
    from += STEP
  }
  from = Math.min(from, shorter)
  while (from < shorter && before.charCodeAt(from) === now.charCodeAt(from)) from++
  if (from > 0 && (splitsPair(before, from) || splitsPair(now, from))) from--
  const [a, b] = [before.length, now.length]
  let same = 0
  while (
    same + STEP <= shorter - from &&
    before.slice(a - same - STEP, a - same) === now.slice(b - same - STEP, b - same)
  ) {
    if (performance.now() > end) return undefined
    same += STEP
  }
  while (same < shorter - from && before.charCodeAt(a - 1 - same) === now.charCodeAt(b - 1 - same)) same++
  if (same > 0 && (splitsPair(before, a - same) || splitsPair(now, b - same))) same--
  return { from, cut: a - same - from, words: now.slice(from, b - same) }
}

const matches = (text: string, { chars, sum }: LastWords) => text.length === chars && sumOf(text) === sum

export function putBack(last: LastWords, disk: DiskText): string | undefined {
  if (disk.readOnly || disk.rev !== last.base || disk.encoding !== last.encoding) return undefined
  if (disk.text.length !== last.was) return undefined
  const text = disk.text.slice(0, last.from) + last.words + disk.text.slice(last.from + last.cut)
  return matches(text, last) ? text : undefined
}

export const isThere = (last: LastWords, disk: DiskText): boolean =>
  !disk.readOnly && disk.text.startsWith(last.words, last.from) && matches(disk.text, last)

const namesIn = (storage: DraftStorage | null): string[] => {
  try {
    const all = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage?.key(i) ?? "")
    return all.filter((name) => name.startsWith(LAST))
  } catch {
    return []
  }
}
const slotOf = (name: string) => PREFIX + name.slice(LAST.length)
const nameOf = (slot: string) => LAST + slot.slice(PREFIX.length)

export function forgetLastWords(
  computer: Pick<Computer, "server" | "code"> | null = currentComputer(),
  storage: DraftStorage | null = reach(() => localStorage),
): void {
  const ours = computer ? `${computer.server} ${computer.code} ` : ""
  for (const name of namesIn(storage)) if (namesOf(slotOf(name))[1].startsWith(ours)) storage?.removeItem(name)
}

export function lastWords(storage: DraftStorage | null) {
  const read = (name: string): LastWords[] => {
    try {
      const last = JSON.parse(storage?.getItem(name) ?? "") as LastWords
      const numbers = [last.at, last.seen, last.from, last.cut, last.was, last.chars, last.sum]
      const whole = numbers.every(Number.isFinite) && typeof last.words === "string" && Array.isArray(last.over)
      return whole ? [{ ...last, slot: slotOf(name) }] : []
    } catch {
      return []
    }
  }
  const drop = (slot: string) => {
    try {
      storage?.removeItem(nameOf(slot))
    } catch {}
  }
  for (const name of namesIn(storage))
    if (read(name).some(({ seen }) => Date.now() - seen > KEPT_MS)) drop(slotOf(name))
  return {
    drop,
    of: (key: string): LastWords[] =>
      namesIn(storage)
        .filter((name) => namesOf(slotOf(name))[1] === key)
        .flatMap(read)
        .sort((a, b) => b.at - a.at),
    keep({ slot, at }: Slot, over: readonly Slot[], draft: Draft, disk: string | undefined, mostMs: number): boolean {
      const { text, base, encoding } = draft
      const change = disk === undefined || base === null || signedOut() ? undefined : changeOf(disk, text, mostMs)
      try {
        if (!storage || !change || change.words.length > MOST_WORDS) throw new Error("not kept")
        const [held, seen] = [draft.held === true, Date.now()]
        const last = {
          at,
          seen,
          over,
          base,
          encoding,
          held,
          ...change,
          was: disk?.length,
          chars: text.length,
          sum: sumOf(text),
        }
        storage.setItem(nameOf(slot), JSON.stringify(last))
        return true
      } catch {
        drop(slot)
        return false
      }
    },
    move(from: string, to: string): void {
      try {
        storage?.setItem(nameOf(to), storage.getItem(nameOf(from)) ?? "")
        drop(from)
      } catch {}
    },
  }
}
