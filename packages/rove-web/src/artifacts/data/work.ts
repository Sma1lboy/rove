import { type Notebook, parseNotebook } from "../notebook/notebook-parse.ts"
import { type Encoding, decodeBytes } from "./decode.ts"
import type { JsonTree } from "./json-parse.ts"
import { findNodes, readJson } from "./json-tree.ts"
import { type TableAsk, tableOrder } from "./table-order.ts"
import { type Delimiter, type Table, guessDelimiter, parseTable } from "./table-parse.ts"

export type DataAsk =
  | {
      readonly op: "table"
      readonly path: string
      readonly bytes: Uint8Array
      readonly whole: boolean
      readonly encoding: Encoding | "auto"
      readonly delimiter: Delimiter | "auto"
    }
  | { readonly op: "json"; readonly path: string; readonly bytes: Uint8Array; readonly whole: boolean }
  | { readonly op: "notebook"; readonly bytes: Uint8Array; readonly whole: boolean }
  | { readonly op: "order"; readonly ask: TableAsk }
  | { readonly op: "find"; readonly query: string }

export interface OpenTable {
  readonly table: Table
  readonly encoding: Encoding
}

const CUT_ROWS = 200

export function openTable(ask: Extract<DataAsk, { op: "table" }>): OpenTable {
  const { text, encoding } = decodeBytes(ask.bytes, ask.encoding)
  const table = parseTable(text, ask.delimiter === "auto" ? guessDelimiter(ask.path, text) : ask.delimiter)
  if (ask.whole) return { table, encoding }
  const cut = table.openQuote && table.rows - table.openQuote.row < CUT_ROWS
  const rows = cut ? (table.openQuote?.row ?? 0) : table.rows - 1
  return { table: { ...table, rows: Math.max(rows, 1), openQuote: cut ? null : table.openQuote }, encoding }
}

export function openJson(ask: Extract<DataAsk, { op: "json" }>): JsonTree {
  const { text } = decodeBytes(ask.bytes)
  if (ask.whole) return readJson(ask.path, text)
  const tree = readJson(ask.path, text)
  if (tree.lines) return readJson(ask.path, text.slice(0, text.lastIndexOf("\n") + 1))
  const cut = tree.fault?.problem === "end" || (tree.fault?.problem === "string" && !text.includes("\n", tree.fault.at))
  return cut ? { ...tree, fault: null } : tree
}

export function openNotebook(ask: Extract<DataAsk, { op: "notebook" }>): Notebook {
  const book = parseNotebook(decodeBytes(ask.bytes).text)
  return ask.whole || book.cells.length === 0 ? book : { ...book, fault: null }
}

export function dataWorker(): (ask: DataAsk) => unknown {
  let table: Table | null = null
  let tree: JsonTree | null = null
  return (ask) => {
    if (ask.op === "table") {
      const opened = openTable(ask)
      table = opened.table
      return opened
    }
    if (ask.op === "json") {
      tree = openJson(ask)
      return tree
    }
    if (ask.op === "notebook") return openNotebook(ask)
    if (ask.op === "order") return table && tableOrder(table, ask.ask)
    return tree && findNodes(tree, ask.query)
  }
}
