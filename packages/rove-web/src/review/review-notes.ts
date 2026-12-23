import { type DiffRow, displayLine } from "../diff/diff.ts"

export interface Note {
  readonly id: string
  readonly filePath: string
  readonly startLine?: number
  readonly line: number
  readonly body: string
  readonly code?: string
  readonly sentAt?: number
}

export interface NotePlace extends Pick<Note, "filePath" | "startLine" | "line" | "code"> {
  readonly before?: string
  readonly alone?: boolean
  readonly firstLine?: number
}

export type NoteFate = "same" | "changed" | "unknown"

const SIGN: Partial<Record<string, string>> = { add: "+", del: "-" }
const MAX_QUOTE_ROWS = 40
const MAX_QUOTE_WIDTH = 160

const encode = (row: DiffRow): string => `${SIGN[row.kind] ?? " "}${row.text.slice(0, MAX_QUOTE_WIDTH)}`

export const noteLabel = (n: Pick<Note, "filePath" | "startLine" | "line">): string =>
  n.startLine !== undefined && n.startLine !== n.line
    ? `${n.filePath}:${n.startLine}-${n.line}`
    : `${n.filePath}:${n.line}`

export function quoteRows(rows: readonly DiffRow[], first: number, last: number): string {
  const lines: string[] = []
  for (let i = first; i <= last && lines.length < MAX_QUOTE_ROWS; i++) {
    const row = rows[i]
    if (row && displayLine(row) !== null) lines.push(encode(row))
  }
  return lines.join("\n")
}

const present = (line: string): string => (line.startsWith("-") ? line : ` ${line.slice(1)}`)

const TELLING_CHARS = 6

function matches(quoted: readonly string[], lines: readonly string[]): number[] {
  const found: number[] = []
  for (let k = 0; k + quoted.length <= lines.length; k++)
    if (quoted.every((line, j) => lines[k + j] === line)) found.push(k)
  return found
}

export function locate(note: NotePlace, rows: readonly DiffRow[]): { first: number; last: number } | null {
  const start = note.startLine ?? note.line
  const sits = rows.flatMap((row, i) => (row.path === note.filePath && displayLine(row) !== null ? [i] : []))
  if (!note.code) {
    const hit = sits.filter((i) => {
      const line = displayLine(rows[i] as DiffRow) as number
      return line >= start && line <= note.line
    })
    const first = hit[0]
    const last = hit[hit.length - 1]
    return first === undefined || last === undefined ? null : { first, last }
  }
  const lines = sits.map((i) => present(encode(rows[i] as DiffRow)))
  const quoted = note.code.split("\n").map(present)
  const was = note.firstLine ?? start
  const lineAt = (k: number) => displayLine(rows[sits[k] as number] as DiffRow) as number
  const follows = (k: number) => note.before === undefined || note.before === (lines[k - 1] ?? "")
  const found = matches(quoted, lines)
  const own = found.find((k) => lineAt(k) === was && (follows(k) || (note.alone === true && found.length === 1)))
  const beside = note.before === undefined ? [] : found.filter(follows)
  const telling = note.alone !== false && note.code.replace(/^[+-]|\s/gm, "").length >= TELLING_CHARS
  const k = own ?? (beside.length === 1 ? beside[0] : found.length === 1 && telling ? found[0] : undefined)
  if (k === undefined) return null
  let end = k + quoted.length - 1
  if (quoted.length >= MAX_QUOTE_ROWS) {
    const tail = sits.findIndex((_, j) => j > end && lineAt(j) === note.line + lineAt(k) - was)
    if (tail > 0) end = tail
  }
  return { first: sits[k] as number, last: sits[end] as number }
}

export function anchorOf(
  rows: readonly DiffRow[],
  first: number,
  last: number,
): Pick<NotePlace, "code" | "before" | "alone" | "firstLine"> {
  const code = quoteRows(rows, first, last)
  const path = rows[first]?.path
  const sits = rows.flatMap((row, i) => (row.path === path && displayLine(row) !== null ? [i] : []))
  const lines = sits.map((i) => present(encode(rows[i] as DiffRow)))
  const k = sits.indexOf(first)
  const firstLine = displayLine(rows[first] as DiffRow)
  return {
    code,
    before: lines[k - 1] ?? "",
    alone: matches(code.split("\n").map(present), lines).length === 1,
    ...(firstLine === null ? {} : { firstLine }),
  }
}

export function sameRow(was: readonly DiffRow[], cursor: number, rows: readonly DiffRow[]): number | null {
  const row = was[cursor]
  if (!row?.path) return null
  if (row.kind === "file") {
    const header = rows.findIndex((now) => now.kind === "file" && now.path === row.path)
    return header < 0 ? null : header
  }
  const line = displayLine(row)
  if (line === null) return null
  return locate({ filePath: row.path, line, ...anchorOf(was, cursor, cursor) }, rows)?.last ?? null
}

export function draftRow(note: NotePlace, rows: readonly DiffRow[]): number | null {
  const at = locate(note, rows)
  if (at) return at.last
  const header = rows.findIndex((row) => row.kind === "file" && row.path === note.filePath)
  return header < 0 ? null : header
}

export function placeNow(note: NotePlace, rows: readonly DiffRow[]): NotePlace {
  const at = locate(note, rows)
  const { filePath, code } = note
  const start = note.startLine ?? note.line
  const now = at && note.code ? displayLine(rows[at.first] as DiffRow) : null
  const moved = now === null ? 0 : now - (note.firstLine ?? start)
  return {
    filePath,
    line: note.line + moved,
    ...(start === note.line ? {} : { startLine: start + moved }),
    ...(code ? { code } : {}),
  }
}

export function noteFate(note: Pick<Note, "code">, fileText: string): NoteFate {
  const quoted = (note.code ?? "")
    .split(/\r?\n/)
    .flatMap((line) => (line && !line.startsWith("-") ? [line.slice(1)] : []))
  if (!quoted.some((line) => line.trim() !== "")) return "unknown"
  const lines = fileText.split(/\r?\n/).map((line) => line.slice(0, MAX_QUOTE_WIDTH))
  const together = matches(quoted, lines).length
  if (together > 0) return together === 1 ? "same" : "unknown"
  let next = 0
  for (const line of lines) if (line === quoted[next]) next++
  return next === quoted.length ? "unknown" : "changed"
}
