import { Growing } from "./growing.ts"

export const DELIMITERS = [",", "\t", ";", "|"] as const
export type Delimiter = (typeof DELIMITERS)[number]

export interface Table {
  readonly text: string
  readonly delimiter: Delimiter
  readonly starts: Uint32Array<ArrayBuffer>
  readonly ends: Uint32Array<ArrayBuffer>
  readonly rowAt: Uint32Array<ArrayBuffer>
  readonly rows: number
  readonly columns: number
  readonly openQuote: { readonly row: number; readonly cell: number } | null
}

const QUOTE = 34
const LF = 10
const CR = 13
const SNIFF_CHARS = 64 * 1024
const SNIFF_ROWS = 50

export function parseTable(text: string, delimiter: Delimiter, maxRows = Number.POSITIVE_INFINITY): Table {
  const starts = new Growing()
  const ends = new Growing()
  const rowAt = new Growing()
  const split = delimiter.charCodeAt(0)
  let openQuote: Table["openQuote"] = null
  let columns = 0
  let at = 0
  rowAt.push(0)
  while (at < text.length && rowAt.length <= maxRows) {
    const first = starts.length
    for (;;) {
      const start = at
      if (openQuote === null && text.charCodeAt(at) === QUOTE) {
        let close = text.indexOf('"', at + 1)
        while (close >= 0 && text.charCodeAt(close + 1) === QUOTE) close = text.indexOf('"', close + 2)
        if (close < 0) openQuote = { row: rowAt.length - 1, cell: starts.length }
        else at = close + 1
      }
      let code = text.charCodeAt(at)
      while (at < text.length && code !== split && code !== LF && code !== CR) code = text.charCodeAt(++at)
      starts.push(start)
      ends.push(at)
      if (at >= text.length || code !== split) break
      at++
    }
    if (text.charCodeAt(at) === CR && text.charCodeAt(at + 1) === LF) at++
    at++
    columns = Math.max(columns, starts.length - first)
    rowAt.push(starts.length)
  }
  return {
    text,
    delimiter,
    starts: starts.done(),
    ends: ends.done(),
    rowAt: rowAt.done(),
    rows: rowAt.length - 1,
    columns,
    openQuote,
  }
}

export function cellText(table: Table, row: number, column: number): string {
  const cell = (table.rowAt[row] as number) + column
  if (cell >= (table.rowAt[row + 1] as number)) return ""
  const raw = table.text.slice(table.starts[cell], table.ends[cell])
  if (raw.charCodeAt(0) !== QUOTE || (table.openQuote !== null && cell >= table.openQuote.cell)) return raw
  let close = raw.indexOf('"', 1)
  while (close >= 0 && raw.charCodeAt(close + 1) === QUOTE) close = raw.indexOf('"', close + 2)
  return close < 0 ? raw : raw.slice(1, close).replaceAll('""', '"') + raw.slice(close + 1)
}

export const cellsIn = (table: Table, row: number): number =>
  (table.rowAt[row + 1] as number) - (table.rowAt[row] as number)

export function guessDelimiter(path: string, text: string): Delimiter {
  if (/\.tsv$/i.test(path)) return "\t"
  const sample = text.slice(0, SNIFF_CHARS)
  let best: { delimiter: Delimiter; share: number; columns: number } | null = null
  for (const delimiter of DELIMITERS) {
    const table = parseTable(sample, delimiter, SNIFF_ROWS)
    const cut = sample.length < text.length && table.rows < SNIFF_ROWS ? 1 : 0
    const widths = new Map<number, number>()
    let counted = 0
    for (let row = 0; row < table.rows - cut; row++) {
      const width = cellsIn(table, row)
      if (width === 1 && cellText(table, row, 0).trim() === "") continue
      counted++
      if (width > 1) widths.set(width, (widths.get(width) ?? 0) + 1)
    }
    for (const [columns, rows] of widths) {
      const share = rows / counted
      if (!best || share > best.share || (share === best.share && columns > best.columns))
        best = { delimiter, share, columns }
    }
  }
  return best?.delimiter ?? ","
}
