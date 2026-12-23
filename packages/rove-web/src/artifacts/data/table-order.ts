import { type Table, cellText, cellsIn } from "./table-parse.ts"

export const FILTER_OPS = ["contains", "lacks", "is", "above", "below", "empty", "filled"] as const
export type FilterOp = (typeof FILTER_OPS)[number]
export const opTakesValue = (op: FilterOp): boolean => op !== "empty" && op !== "filled"

export interface TableFilter {
  readonly column: number
  readonly op: FilterOp
  readonly value: string
}

export const filterOn = ({ op, value }: TableFilter): boolean => !opTakesValue(op) || value.trim() !== ""

export interface TableAsk {
  readonly query: string
  readonly filters: readonly TableFilter[]
  readonly sort: { readonly column: number; readonly down: boolean } | null
  readonly header: boolean
  readonly locale: string
}

const GROUPED = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/

export function numberIn(cell: string): number {
  let text = cell.trim()
  if (text === "") return Number.NaN
  text = text.replace(/^([-+]?)[$€£¥￥]\s?/, "$1").replace(/\s?%$/, "")
  if (GROUPED.test(text)) text = text.replaceAll(",", "")
  return /^[-+]?(?:\d|\.\d)[\d.eE+-]*$/.test(text) ? Number(text) : Number.NaN
}

function filterTest(filter: TableFilter, order: Intl.Collator): (cell: string) => boolean {
  const { op } = filter
  if (op === "empty") return (cell) => cell.trim() === ""
  if (op === "filled") return (cell) => cell.trim() !== ""
  const want = filter.value.trim().toLowerCase()
  if (want === "") return () => true
  if (op === "contains") return (cell) => cell.toLowerCase().includes(want)
  if (op === "lacks") return (cell) => !cell.toLowerCase().includes(want)
  if (op === "is") return (cell) => cell.trim().toLowerCase() === want
  const limit = numberIn(want)
  const sign = op === "above" ? 1 : -1
  return (cell) => {
    if (cell.trim() === "") return false
    if (Number.isNaN(limit)) return order.compare(cell, want) * sign > 0
    return (numberIn(cell) - limit) * sign > 0
  }
}

export function tableOrder(table: Table, ask: TableAsk): Uint32Array<ArrayBuffer> | null {
  const query = ask.query.trim().toLowerCase()
  if (query === "" && ask.filters.length === 0 && !ask.sort) return null
  const collator = new Intl.Collator(ask.locale, { numeric: true, sensitivity: "base" })
  const tests = ask.filters.map((filter) => ({ column: filter.column, passes: filterTest(filter, collator) }))
  const hit = (row: number): boolean => {
    for (let column = 0; column < cellsIn(table, row); column++)
      if (cellText(table, row, column).toLowerCase().includes(query)) return true
    return false
  }
  const picked: number[] = []
  for (let row = ask.header ? 1 : 0; row < table.rows; row++) {
    if (tests.every(({ column, passes }) => passes(cellText(table, row, column))) && (query === "" || hit(row)))
      picked.push(row)
  }
  const { sort } = ask
  if (!sort) return Uint32Array.from(picked)
  const sign = sort.down ? -1 : 1
  const keyed = picked.map((row) => {
    const text = cellText(table, row, sort.column).trim()
    const number = numberIn(text)
    return { row, text, number, rank: text === "" ? 2 : Number.isNaN(number) ? 1 : 0 }
  })
  keyed.sort((a, b) => {
    if (a.rank === 2 || b.rank === 2) return a.rank === b.rank ? a.row - b.row : a.rank - b.rank
    const by =
      a.rank !== b.rank ? a.rank - b.rank : a.rank === 0 ? a.number - b.number : collator.compare(a.text, b.text)
    return by * sign || a.row - b.row
  })
  return Uint32Array.from(keyed, (key) => key.row)
}
