import type { Span, SyntaxKind } from "./diff-syntax.ts"
import type { DiffRow } from "./diff.ts"

export interface Range {
  readonly from: number
  readonly to: number
}

export const shifted = <T extends Range>(by: number, ranges: readonly T[] = []): readonly T[] =>
  by === 0
    ? ranges
    : ranges.flatMap((range) =>
        range.to > by ? [{ ...range, from: Math.max(0, range.from - by), to: range.to - by }] : [],
      )

export function pairRows(rows: readonly DiffRow[]): Map<number, number> {
  const pairs = new Map<number, number>()
  let i = 0
  while (i < rows.length) {
    if (rows[i]?.kind !== "del") {
      i++
      continue
    }
    const dels = i
    while (rows[i]?.kind === "del") i++
    const adds = i
    while (rows[i]?.kind === "add") i++
    for (let k = 0; k < Math.min(adds - dels, i - adds); k++) {
      pairs.set(dels + k, adds + k)
      pairs.set(adds + k, dels + k)
    }
  }
  return pairs
}

const MAX_TOKENS = 400
const tokens = (text: string): string[] => text.match(/\w+|\s+|[^\w\s]/g) ?? []

export function wordRanges(text: string, other: string): Range[] {
  const a = tokens(text)
  const b = tokens(other)
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) return []
  const w = b.length + 1
  const lcs = new Uint16Array((a.length + 1) * w)
  for (let x = a.length - 1; x >= 0; x--)
    for (let y = b.length - 1; y >= 0; y--)
      lcs[x * w + y] =
        a[x] === b[y]
          ? (lcs[(x + 1) * w + y + 1] ?? 0) + 1
          : Math.max(lcs[(x + 1) * w + y] ?? 0, lcs[x * w + y + 1] ?? 0)
  const out: Range[] = []
  let shared = false
  let at = 0
  let x = 0
  let y = 0
  while (x < a.length) {
    const tok = a[x] as string
    if (y < b.length && tok === b[y]) {
      if (/\S/.test(tok)) shared = true
      y++
    } else if (y < b.length && (lcs[x * w + y + 1] ?? 0) > (lcs[(x + 1) * w + y] ?? 0)) {
      y++
      continue
    } else {
      const last = out[out.length - 1]
      if (last && last.to === at) out[out.length - 1] = { from: last.from, to: at + tok.length }
      else out.push({ from: at, to: at + tok.length })
    }
    at += tok.length
    x++
  }
  return shared ? out : []
}

export function matchRanges(text: string, query: string): Range[] {
  const out: Range[] = []
  if (!query) return out
  const hay = text.toLowerCase()
  const needle = query.toLowerCase()
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length))
    out.push({ from: at, to: at + needle.length })
  return out
}

export interface Piece {
  readonly at: number
  readonly text: string
  readonly kind?: SyntaxKind
  readonly word: boolean
  readonly match: boolean
}

const inside = (ranges: readonly Range[], at: number) => ranges.some((r) => at >= r.from && at < r.to)

export function paint(
  text: string,
  syntax: readonly Span[] = [],
  words: readonly Range[] = [],
  matches: readonly Range[] = [],
): Piece[] {
  const cuts = new Set([0, text.length])
  for (const r of [...syntax, ...words, ...matches]) {
    if (r.from < text.length) cuts.add(r.from)
    if (r.to < text.length) cuts.add(r.to)
  }
  const at = [...cuts].sort((p, q) => p - q)
  const out: Piece[] = []
  for (let n = 0; n + 1 < at.length; n++) {
    const from = at[n] as number
    const kind = syntax.find((s) => from >= s.from && from < s.to)?.kind
    out.push({
      at: from,
      text: text.slice(from, at[n + 1]),
      ...(kind ? { kind } : {}),
      word: inside(words, from),
      match: inside(matches, from),
    })
  }
  return out
}

export function searchHits(rows: readonly DiffRow[], query: string): number[] {
  if (!query) return []
  const needle = query.toLowerCase()
  const out: number[] = []
  rows.forEach((row, i) => {
    if (row.kind !== "hunk" && row.kind !== "meta" && row.text.toLowerCase().includes(needle)) out.push(i)
  })
  return out
}
