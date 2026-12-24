import { charWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { TerminalSnapshotWindow } from "./pty-types"
import { ATTR, type Chunk, type RGB } from "./sgr"
import { type RowWrapFlags, isWrapContinuation } from "./terminal-wrap"

export type CellPoint = { readonly row: number; readonly col: number }
export type SelectionRange = { readonly anchor: CellPoint; readonly head: CellPoint }

export function pointerCell(
  viewCol: number,
  viewRow: number,
  grid: { cols: number; rows: number },
  visibleStart: number,
  snapshotLength: number,
): { cell: CellPoint; edgePull: number } {
  const col = Math.min(grid.cols - 1, Math.max(0, viewCol))
  const row = Math.min(Math.max(0, snapshotLength - 1), Math.max(0, visibleStart + viewRow))
  const lastRow = grid.rows - 1
  const edgePull = viewRow <= 0 ? viewRow - 1 : viewRow >= lastRow ? viewRow - lastRow + 1 : 0
  return { cell: { row, col }, edgePull }
}

export function orderRange(range: SelectionRange): { start: CellPoint; end: CellPoint } {
  const { anchor, head } = range
  const headFirst = head.row < anchor.row || (head.row === anchor.row && head.col < anchor.col)
  return headFirst ? { start: head, end: anchor } : { start: anchor, end: head }
}

export function rowSpan(range: SelectionRange, row: number, width: number): readonly [number, number] | null {
  const { start, end } = orderRange(range)
  if (row < start.row || row > end.row) return null
  const from = row === start.row ? start.col : 0
  const to = row === end.row ? end.col + 1 : width
  return from < to ? [from, to] : null
}

function rowText(row: readonly Chunk[]): string {
  let s = ""
  for (const chunk of row) s += chunk.text
  return s
}

function textCells(text: string): number {
  let cells = 0
  for (const ch of text) cells += charWidth(ch.codePointAt(0) as number)
  return cells
}

type CellSlice = { readonly before: string; readonly selected: string; readonly after: string }

function sliceTextByCells(text: string, from: number, to: number): CellSlice {
  let before = ""
  let selected = ""
  let after = ""
  let col = 0
  let lastPart: keyof CellSlice = "before"

  for (const ch of text) {
    const width = charWidth(ch.codePointAt(0) as number)
    if (width === 0) {
      if (lastPart === "selected") selected += ch
      else if (lastPart === "after") after += ch
      else before += ch
      continue
    }

    const end = col + width
    if (end <= from) {
      before += ch
      lastPart = "before"
    } else if (col >= to) {
      after += ch
      lastPart = "after"
    } else {
      selected += ch
      lastPart = "selected"
    }
    col = end
  }

  return { before, selected, after }
}

export function extractSelection(
  rows: readonly (readonly Chunk[])[],
  range: SelectionRange,
  wrapped?: RowWrapFlags,
): string {
  const { start, end } = orderRange(range)
  const first = Math.max(0, start.row)
  const lines: string[] = []
  const walls: { glyph: string; column: number }[] = []
  for (let r = first; r <= Math.min(rows.length - 1, end.row); r++) {
    const text = rowText(rows[r] ?? [])
    const span = rowSpan(range, r, Math.max(textCells(text), 1))
    const parts = span ? sliceTextByCells(text, span[0], span[1]) : { before: "", selected: "" }
    const slice = parts.selected
    const trimmed = slice.trimEnd()
    walls.push({ glyph: trimmed.slice(-1), column: textCells(parts.before) + textCells(trimmed) - 1 })
    if (r > first && isWrapContinuation(wrapped, r) && lines.length > 0) lines[lines.length - 1] += slice
    else lines.push(slice)
  }
  const precedingWalls = walls.slice(0, -1)
  const wall = precedingWalls[0]
  const hasSoftWrap = wrapped?.slice(first, first + walls.length).some(Boolean)
  const framed =
    !hasSoftWrap &&
    precedingWalls.length >= 2 &&
    wall !== undefined &&
    /^[│┃║╎┆┊]$/.test(wall.glyph) &&
    precedingWalls.every((candidate) => candidate.glyph === wall.glyph && candidate.column === wall.column)
  return lines
    .map((line, index) => {
      const trimmed = line.trimEnd()
      return framed && index < lines.length - 1 ? trimmed.slice(0, -1).trimEnd() : trimmed
    })
    .join("\n")
}

export type SpanPaint = "inverse" | { readonly fg: RGB; readonly bg: RGB }

function paintChunk(chunk: Chunk, text: string, paint: SpanPaint): Chunk {
  if (paint === "inverse") return { ...chunk, text, attributes: (chunk.attributes ?? 0) ^ ATTR.INVERSE }
  return { ...chunk, text, fg: paint.fg, bg: paint.bg }
}

function overlayRowSpan(row: readonly Chunk[], from: number, to: number, paint: SpanPaint): Chunk[] {
  const out: Chunk[] = []
  let col = 0
  for (const chunk of row) {
    const start = col
    const end = start + textCells(chunk.text)
    col = end
    if (end <= from || start >= to) {
      out.push(chunk)
      continue
    }
    const { before, selected, after } = sliceTextByCells(chunk.text, from - start, to - start)
    if (before) out.push({ ...chunk, text: before })
    out.push(paintChunk(chunk, selected, paint))
    if (after) out.push({ ...chunk, text: after })
  }
  if (col < to) {
    const gap = from - col
    if (gap > 0) out.push({ text: " ".repeat(gap) })
    out.push(paintChunk({ text: "" }, " ".repeat(to - Math.max(col, from)), paint))
  }
  return out
}

export type SelectionShadow = {
  readonly above: readonly (readonly Chunk[])[]
  readonly below: readonly (readonly Chunk[])[]
}

export const EMPTY_SHADOW: SelectionShadow = { above: [], below: [] }

const SHADOW_ROW_CAP = 2000

export function snapshotShift(prev: readonly (readonly Chunk[])[], next: readonly (readonly Chunk[])[]): number {
  if (prev === next || prev.length === 0 || next.length === 0) return 0
  const prevText = prev.map(rowText)
  const nextText = next.map(rowText)
  const maxShift = Math.min(prev.length, next.length) - 1
  let best = 0
  let bestScore = -1
  let bestOverlap = 0
  for (let k = -maxShift; k <= maxShift; k++) {
    let score = 0
    let overlap = 0
    for (let i = 0; i < prevText.length; i++) {
      const j = i + k
      if (j < 0 || j >= nextText.length) continue
      const t = prevText[i] as string
      if (t.trim() === "") continue
      overlap++
      if (t === nextText[j]) score++
    }
    if (score > bestScore || (score === bestScore && Math.abs(k) < Math.abs(best))) {
      best = k
      bestScore = score
      bestOverlap = overlap
    }
  }
  return bestScore > 1 && bestScore * 2 > bestOverlap ? best : 0
}

export function shiftShadow(
  shadow: SelectionShadow,
  previous: readonly (readonly Chunk[])[],
  shift: number,
  cap = SHADOW_ROW_CAP,
): SelectionShadow {
  if (shift === 0) return shadow
  let above = shadow.above
  let below = shadow.below
  if (shift > 0) {
    below = [...previous.slice(Math.max(0, previous.length - shift)), ...below]
    above = above.slice(0, Math.max(0, above.length - shift))
  } else {
    above = [...above, ...previous.slice(0, Math.min(previous.length, -shift))]
    below = below.slice(Math.min(below.length, -shift))
  }
  if (above.length > cap) above = above.slice(above.length - cap)
  if (below.length > cap) below = below.slice(0, cap)
  return { above, below }
}

export function clampRowToShadow(row: number, snapshotLength: number, shadow: SelectionShadow): number {
  return Math.min(snapshotLength - 1 + shadow.below.length, Math.max(0 - shadow.above.length, row))
}

export type SelectionShiftState = {
  readonly anchor: CellPoint | null
  readonly head: CellPoint | null
  readonly shadow: SelectionShadow
}

export function followContentShift(
  state: SelectionShiftState,
  prev: readonly (readonly Chunk[])[],
  next: readonly (readonly Chunk[])[],
  dragging: boolean,
): SelectionShiftState {
  if (!state.anchor) return state
  const shift = snapshotShift(prev, next)
  if (shift === 0) return state
  const shadow = shiftShadow(state.shadow, prev, shift)
  const follow = (cell: CellPoint | null): CellPoint | null =>
    cell ? { row: clampRowToShadow(cell.row + shift, next.length, shadow), col: cell.col } : cell
  return { anchor: follow(state.anchor), head: dragging ? state.head : follow(state.head), shadow }
}

export function extractShadowedSelection(
  snapshot: readonly (readonly Chunk[])[],
  shadow: SelectionShadow,
  range: SelectionRange,
  wrapped?: RowWrapFlags,
): string {
  if (shadow.above.length === 0 && shadow.below.length === 0) return extractSelection(snapshot, range, wrapped)
  const offset = shadow.above.length
  const rows = [...shadow.above, ...snapshot, ...shadow.below]
  const shifted = wrapped
    ? [...new Array<boolean>(offset).fill(false), ...wrapped, ...new Array<boolean>(shadow.below.length).fill(false)]
    : undefined
  return extractSelection(
    rows,
    {
      anchor: { row: range.anchor.row + offset, col: range.anchor.col },
      head: { row: range.head.row + offset, col: range.head.col },
    },
    shifted,
  )
}

export function appTookMouse(previouslyOwned: boolean, ownedNow: boolean): boolean {
  return ownedNow && !previouslyOwned
}

export function overlaySelection(
  rows: readonly (readonly Chunk[])[],
  range: SelectionRange | null,
  firstRow: number,
  width: number,
  paint: SpanPaint = "inverse",
): readonly (readonly Chunk[])[] {
  if (!range) return rows
  return rows.map((row, i) => {
    const span = rowSpan(range, firstRow + i, width)
    return span ? overlayRowSpan(row, span[0], span[1], paint) : row
  })
}

export function followWindowShift(
  state: SelectionShiftState,
  prev: TerminalSnapshotWindow | null,
  next: TerminalSnapshotWindow | null,
  snapshotLength: number,
  dragging: boolean,
): SelectionShiftState | null {
  if (!state.anchor || !prev || !next) return state
  if (prev.epoch !== next.epoch) return null
  const delta = next.startLine - prev.startLine
  if (delta === 0) return state
  const follow = (cell: CellPoint): CellPoint => ({
    row: clampRowToShadow(cell.row - delta, snapshotLength, state.shadow),
    col: cell.col,
  })
  return {
    shadow: state.shadow,
    anchor: follow(state.anchor),
    head: dragging || !state.head ? state.head : follow(state.head),
  }
}
