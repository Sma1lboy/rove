import { charWidth } from "@sma1lboy/rove-daemon/char-width.ts"

export { charWidth }

export function displayWidth(s: string): number {
  let width = 0
  for (const ch of s) width += charWidth(ch.codePointAt(0) as number)
  return width
}

export function approxCharCells(cp: number): 1 | 2 {
  return cp >= 0x1100 ? 2 : 1
}

export function approxCellWidth(s: string): number {
  let n = 0
  for (const ch of s) n += approxCharCells(ch.codePointAt(0) ?? 0)
  return n
}

export function padEndCells(s: string, cells: number): string {
  const deficit = cells - displayWidth(s)
  return deficit <= 0 ? s : s + " ".repeat(deficit)
}
