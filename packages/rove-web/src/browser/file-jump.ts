import type { SearchHit } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import type { Range } from "../diff/diff-paint.ts"

export interface FilePlace {
  readonly line: number
  readonly column?: number
  readonly hit?: Pick<SearchHit, "text" | "ranges">
}

export interface FileJump extends FilePlace {
  readonly at: number
}

let made = 0
let taken = 0

export const jumpTo = (place: FilePlace): FileJump => ({ ...place, at: ++made })

export const placeOf = (line?: number, column?: number): FilePlace | undefined =>
  line ? { line, ...(column ? { column } : {}) } : undefined

export const jumpWaits = (jump: FileJump | undefined): jump is FileJump => jump !== undefined && jump.at > taken

export function takeJump(jump: FileJump): void {
  taken = Math.max(taken, jump.at)
}

function snippetStart(line: string, text: string): number | null {
  const lead = text.startsWith("…") ? 1 : 0
  const tail = text.endsWith("…") ? 1 : 0
  for (const [from, to] of [
    [0, 0],
    [lead, 0],
    [0, tail],
    [lead, tail],
  ] as const) {
    const at = line.indexOf(text.slice(from, text.length - to))
    if (at >= 0) return at - from
  }
  return null
}

export function jumpRanges({ hit, column }: FilePlace, line: string): Range[] {
  if (hit) {
    const start = snippetStart(line, hit.text)
    return start === null ? [] : hit.ranges.map(([from, to]) => ({ from: start + from, to: start + to }))
  }
  if (!column) return []
  const word = /[\p{L}\p{N}_$]+|\S/uy
  word.lastIndex = column - 1
  return word.test(line) ? [{ from: column - 1, to: word.lastIndex }] : []
}
