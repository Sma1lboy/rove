import { DIM, type DotLook, STEP_MS, dotLevels, waitingDips } from "@sma1lboy/rove-core/lib/status-dots.ts"

const WORKING_LIT = DIM + (1 - DIM) * 0.25
const SETTLED_LIT = 0.3

export function litDots(look: DotLook, now: number): readonly number[] {
  if (look === "waiting") return [0, 1, 2, 3, 4, 5, 6, 7, 8]
  const floor = look === "working" ? WORKING_LIT : SETTLED_LIT
  return dotLevels(look, now / STEP_MS, Number.POSITIVE_INFINITY).flatMap((level, dot) => (level > floor ? [dot] : []))
}

export function dotsDip(look: DotLook, now: number): boolean {
  return look === "waiting" && waitingDips(now / STEP_MS)
}

const LEFT = [0x01, 0x02, 0x04]
const RIGHT = [0x08, 0x10, 0x20]

function braille(lit: readonly number[], cols: number): string {
  const cells = new Array<number>(Math.ceil(cols / 2)).fill(0)
  for (const dot of lit) {
    const row = Math.floor(dot / cols)
    const col = dot % cols
    const cell = Math.floor(col / 2)
    cells[cell] = (cells[cell] ?? 0) | ((col % 2 === 0 ? LEFT : RIGHT)[row] ?? 0)
  }
  return String.fromCodePoint(...cells.map((bits) => 0x2800 + bits))
}

export function dotsGlyph(lit: readonly number[]): string {
  return braille(lit, 3)
}
