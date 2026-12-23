import { numberIn } from "./table-order.ts"
import { type Table, cellText } from "./table-parse.ts"

const PAD_PX = 22
const MIN_PX = 56
const MAX_PX = 340
const HEAD_EXTRA_PX = 18
const SAMPLE_ROWS = 200
const SAMPLE_CELLS = 40_000

export const textPx = (text: string, charPx: number): number => {
  let chars = 0
  for (const char of text.slice(0, 60)) chars += (char.codePointAt(0) as number) > 0x2e7f ? 1.7 : 1
  return Math.ceil(chars * charPx) + PAD_PX
}

export interface Columns {
  readonly names: readonly string[]
  readonly lefts: readonly number[]
  readonly total: number
  readonly numeric: readonly boolean[]
  readonly charPx: number
}

export function tableColumns(table: Table, header: boolean, unnamed: (n: number) => string, charPx: number): Columns {
  const first = header ? 1 : 0
  const rows = Math.min(table.rows, first + SAMPLE_ROWS, first + Math.ceil(SAMPLE_CELLS / Math.max(table.columns, 1)))
  const names: string[] = []
  const lefts: number[] = [0]
  const numeric: boolean[] = []
  for (let column = 0; column < table.columns; column++) {
    const name = (header && table.rows > 0 && cellText(table, 0, column).trim()) || unnamed(column + 1)
    let width = textPx(name, charPx) + HEAD_EXTRA_PX
    let filled = 0
    let numbers = 0
    for (let row = first; row < rows; row++) {
      const text = cellText(table, row, column)
      width = Math.max(width, textPx(text, charPx))
      if (text.trim() === "") continue
      filled++
      if (!Number.isNaN(numberIn(text))) numbers++
    }
    names.push(name)
    numeric.push(filled > 0 && numbers / filled > 0.9)
    lefts.push((lefts[column] as number) + Math.round(Math.min(MAX_PX, Math.max(MIN_PX, width))))
  }
  return { names, lefts, total: lefts.at(-1) as number, numeric, charPx }
}

export function columnSpan(lefts: readonly number[], from: number, to: number): readonly [number, number] {
  const last = lefts.length - 1
  let first = 0
  let high = last
  while (first < high) {
    const mid = (first + high) >> 1
    if ((lefts[mid + 1] ?? Number.POSITIVE_INFINITY) <= from) first = mid + 1
    else high = mid
  }
  let end = first
  while (end < last && (lefts[end] as number) < to) end++
  return [Math.min(first, last), end]
}
