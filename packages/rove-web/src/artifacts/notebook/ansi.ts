export interface AnsiPiece {
  readonly text: string
  readonly ink?: number | string
  readonly fill?: number | string
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
}

type Look = Omit<AnsiPiece, "text">

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw terminal escapes is the point
const ESCAPE = /\x1b(?:\[([0-9;:]*)([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\^_])/g

function wide(codes: readonly number[], at: number): { readonly colour?: number | string; readonly used: number } {
  const n = codes[at + 2] ?? 0
  if (codes[at + 1] === 2) return { colour: `rgb(${n},${codes[at + 3] ?? 0},${codes[at + 4] ?? 0})`, used: 4 }
  if (codes[at + 1] !== 5) return { used: 1 }
  if (n < 16) return { colour: n, used: 2 }
  if (n > 231) return { colour: `rgb(${Array(3).fill(8 + (n - 232) * 10)})`, used: 2 }
  const step = (value: number) => (value === 0 ? 0 : 55 + value * 40)
  const cube = n - 16
  return { colour: `rgb(${step(Math.floor(cube / 36))},${step(Math.floor(cube / 6) % 6)},${step(cube % 6)})`, used: 2 }
}

function restyle(look: Look, params: string): Look {
  const codes = params.split(/[;:]/).map(Number)
  let next = look
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i] as number
    const tens = Math.floor(code / 10)
    const bright = tens === 9 || tens === 10
    if (code === 0) next = {}
    else if (code === 1) next = { ...next, bold: true }
    else if (code === 3) next = { ...next, italic: true }
    else if (code === 4) next = { ...next, underline: true }
    else if (code === 22) next = { ...next, bold: false }
    else if (code === 23) next = { ...next, italic: false }
    else if (code === 24) next = { ...next, underline: false }
    else if (code === 39) next = { ...next, ink: undefined }
    else if (code === 49) next = { ...next, fill: undefined }
    else if (code === 38 || code === 48) {
      const { colour, used } = wide(codes, i)
      next = { ...next, [code === 38 ? "ink" : "fill"]: colour }
      i += used
    } else if ((tens === 3 || tens === 9) && code % 10 < 8) next = { ...next, ink: (code % 10) + (bright ? 8 : 0) }
    else if ((tens === 4 || tens === 10) && code % 10 < 8) next = { ...next, fill: (code % 10) + (bright ? 8 : 0) }
  }
  return next
}

export function ansiPieces(text: string): AnsiPiece[] {
  const pieces: AnsiPiece[] = []
  let look: Look = {}
  let from = 0
  for (const match of text.matchAll(ESCAPE)) {
    if (match.index > from) pieces.push({ ...look, text: text.slice(from, match.index) })
    if (match[2] === "m") look = restyle(look, match[1] ?? "")
    from = match.index + match[0].length
  }
  if (from < text.length) pieces.push({ ...look, text: text.slice(from) })
  return pieces
}
