const OVERSCAN = 16

const PRE_LAYOUT_ROWS = 64

export function rowWindowRange(top: number, height: number, rowCount: number): { start: number; end: number } {
  if (rowCount <= 0) return { start: 0, end: 0 }
  if (height <= 0) return { start: 0, end: Math.min(rowCount, PRE_LAYOUT_ROWS) }
  const end = Math.min(rowCount, Math.ceil(top + height) + OVERSCAN)
  const start = Math.max(0, Math.min(Math.floor(top) - OVERSCAN, end - 1))
  return { start, end }
}
