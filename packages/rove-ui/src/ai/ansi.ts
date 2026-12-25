export type AnsiColor = number | string | undefined
export interface AnsiStyle {
  readonly fg: AnsiColor
  readonly bg: AnsiColor
  readonly bold: boolean
  readonly dim: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly inverse: boolean
  readonly strike: boolean
}
export interface AnsiSpan {
  readonly text: string
  readonly style: AnsiStyle
}

export const ANSI_PLAIN: AnsiStyle = {
  fg: undefined,
  bg: undefined,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
  strike: false,
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const SEQUENCE = new RegExp(
  `${ESC}\\[([0-9;:?<=>]*)[ -/]*([@-~])|${ESC}\\[[0-9;:?<=>]*$|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)?|${ESC}[@-Z\\\\^_]?|\\r|\\n|${BEL}`,
  "g",
)

function from256(n: number): AnsiColor {
  if (n < 16) return n
  if (n >= 232) {
    const grey = 8 + 10 * (n - 232)
    return `rgb(${grey} ${grey} ${grey})`
  }
  const level = (v: number) => (v ? 55 + 40 * v : 0)
  const c = n - 16
  return `rgb(${level(Math.floor(c / 36))} ${level(Math.floor(c / 6) % 6)} ${level(c % 6)})`
}

function sgr(style: AnsiStyle, params: readonly number[]): AnsiStyle {
  let s = style
  for (let i = 0; i < params.length; i++) {
    const p = params[i] ?? 0
    if (p === 0) s = ANSI_PLAIN
    else if (p === 1) s = { ...s, bold: true }
    else if (p === 2) s = { ...s, dim: true }
    else if (p === 3) s = { ...s, italic: true }
    else if (p === 4) s = { ...s, underline: true }
    else if (p === 7) s = { ...s, inverse: true }
    else if (p === 9) s = { ...s, strike: true }
    else if (p === 22) s = { ...s, bold: false, dim: false }
    else if (p === 23) s = { ...s, italic: false }
    else if (p === 24) s = { ...s, underline: false }
    else if (p === 27) s = { ...s, inverse: false }
    else if (p === 29) s = { ...s, strike: false }
    else if (p >= 30 && p <= 37) s = { ...s, fg: p - 30 }
    else if (p >= 90 && p <= 97) s = { ...s, fg: p - 82 }
    else if (p === 39) s = { ...s, fg: undefined }
    else if (p >= 40 && p <= 47) s = { ...s, bg: p - 40 }
    else if (p >= 100 && p <= 107) s = { ...s, bg: p - 92 }
    else if (p === 49) s = { ...s, bg: undefined }
    else if (p === 38 || p === 48) {
      const key = p === 38 ? "fg" : "bg"
      if (params[i + 1] === 5) {
        s = { ...s, [key]: from256(params[i + 2] ?? 0) }
        i += 2
      } else if (params[i + 1] === 2) {
        s = { ...s, [key]: `rgb(${params[i + 2] ?? 0} ${params[i + 3] ?? 0} ${params[i + 4] ?? 0})` }
        i += 4
      }
    }
  }
  return s
}

interface Cell {
  readonly ch: string
  readonly style: AnsiStyle
}

function spans(cells: readonly Cell[]): AnsiSpan[] {
  const out: AnsiSpan[] = []
  for (const cell of cells) {
    const last = out.at(-1)
    if (last && last.style === cell.style) out[out.length - 1] = { text: last.text + cell.ch, style: last.style }
    else out.push({ text: cell.ch, style: cell.style })
  }
  return out
}

export function parseAnsi(input: string): AnsiSpan[][] {
  const lines: AnsiSpan[][] = []
  let cells: Cell[] = []
  let col = 0
  let style = ANSI_PLAIN
  let at = 0
  const write = (text: string) => {
    for (const ch of text) cells[col++] = { ch, style }
  }
  for (const hit of input.matchAll(SEQUENCE)) {
    if (hit.index > at) write(input.slice(at, hit.index))
    at = hit.index + hit[0].length
    const [all, params = "", final] = hit
    if (all === "\n") {
      lines.push(spans(cells))
      cells = []
      col = 0
    } else if (all === "\r") col = 0
    else if (final === "m")
      style = sgr(
        style,
        params.split(/[;:]/).map((p) => Number.parseInt(p, 10) || 0),
      )
    else if (final === "K") cells = params === "2" ? [] : params === "1" ? cells : cells.slice(0, col)
  }
  if (at < input.length) write(input.slice(at))
  lines.push(spans(cells))
  return lines
}

export const stripAnsi = (input: string): string =>
  parseAnsi(input)
    .map((line) => line.map((span) => span.text).join(""))
    .join("\n")
