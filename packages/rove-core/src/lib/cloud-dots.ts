export const TERMINAL_CLOUD_DOT_ROWS = [".##.", "#..#", "####"] as const

const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
] as const

export function brailleOf(rows: readonly string[]): string {
  const width = Math.max(...rows.map((row) => row.length))
  let out = ""
  for (let col = 0; col < width; col += 2) {
    let bits = 0
    for (const [y, row] of rows.entries()) {
      if (row[col] === "#") bits |= BRAILLE_BITS[y]?.[0] ?? 0
      if (row[col + 1] === "#") bits |= BRAILLE_BITS[y]?.[1] ?? 0
    }
    out += String.fromCodePoint(0x2800 + bits)
  }
  return out
}
