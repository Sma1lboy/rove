import { SearchQuery } from "@codemirror/search"
import { EditorState, Text } from "@codemirror/state"

export interface FindAsk {
  readonly search: string
  readonly caseSensitive: boolean
  readonly regexp: boolean
  readonly wholeWord: boolean
  readonly wordChars: string
}

export interface Match {
  readonly from: number
  readonly to: number
}

export type Matches = Uint32Array

export function matchesOf(text: string, { wordChars, ...ask }: FindAsk): Matches {
  const query = new SearchQuery(ask)
  if (!query.valid) return new Uint32Array()
  const state = EditorState.create({
    doc: Text.of(text.split("\n")),
    extensions: EditorState.languageData.of(() => [{ wordChars }]),
  })
  const cursor = query.getCursor(state)
  const ends: number[] = []
  for (let next = cursor.next(); !next.done; next = cursor.next()) ends.push(next.value.from, next.value.to)
  return Uint32Array.from(ends)
}

const count = (all: Matches): number => all.length / 2

const matchAt = (all: Matches, at: number): Match => ({ from: all[at * 2] as number, to: all[at * 2 + 1] as number })

function firstFrom(all: Matches, from: number): number {
  let [low, high] = [0, count(all)]
  while (low < high) {
    const mid = (low + high) >> 1
    if (matchAt(all, mid).from < from) low = mid + 1
    else high = mid
  }
  return low
}

const same = (a: Match, b: Match) => a.from === b.from && a.to === b.to

export function placeOf(all: Matches, here: Match): number | null {
  const at = firstFrom(all, here.from)
  return at < count(all) && same(matchAt(all, at), here) ? at + 1 : null
}

export function matchNear(all: Matches, from: number): Match | null {
  const many = count(all)
  return many === 0 ? null : matchAt(all, firstFrom(all, from) % many)
}

export function matchBeside(all: Matches, here: Match, forward: boolean): Match | null {
  const many = count(all)
  if (many === 0) return null
  const on = placeOf(all, here)
  const at =
    on === null ? firstFrom(all, forward ? here.to : here.from) - (forward ? 0 : 1) : on - 1 + (forward ? 1 : -1)
  return matchAt(all, (at + many) % many)
}
