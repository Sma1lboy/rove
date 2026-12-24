import { charWidth } from "../../char-width.ts"

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw ANSI escapes is the point
const CURSOR_DOWN_RE = /\x1b\[(\d*)[BE]/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw ANSI escapes is the point
const CURSOR_POSITION_RE = /\x1b\[[\d;]*[Hf]/g
const MAX_ROWS_PER_ESCAPE = 200

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping raw ANSI escapes is the point
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[PX^_][^\x1b]*\x1b\\|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -/]*[0-~]/g

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping raw control bytes is the point
const CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

export function stripTerminalControls(text: string): string {
  return text.replace(ANSI_RE, "").replace(CONTROL_RE, "")
}

function breakRowsOnCursorMotion(raw: string): string {
  return raw
    .replace(CURSOR_DOWN_RE, (_m, count: string) =>
      "\n".repeat(Math.min(MAX_ROWS_PER_ESCAPE, Math.max(1, Number.parseInt(count, 10) || 1))),
    )
    .replace(CURSOR_POSITION_RE, "\n")
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: raw terminal bytes are the point
const COLUMN_MOVE_RE = /^\x1b\[\d*[CDG]$/
// biome-ignore lint/suspicious/noControlCharactersInRegex: raw terminal bytes are the point
const LINE_END_RE = /(?:\r|\x08|\x1b\[\d*[CDG])*\n/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: raw terminal bytes are the point
const STEP_RE = /\x1b\[(\d*)([CDG])|[\s\S]/gu
const TAB_CELLS = 8

function columnAfter(col: number, move: string, count: number): number {
  if (move === "G") return count - 1
  return Math.max(0, move === "C" ? col + count : col - count)
}

function lastPaint(line: string, cols: number): string {
  let kept = ""
  let row = ""
  let col = 0
  let probe = ""
  for (const step of line.matchAll(STEP_RE)) {
    const [text, count, move] = step
    if (move) col = columnAfter(col, move, Number.parseInt(count ?? "", 10) || 1)
    else if (text === "\b") col = Math.max(0, col - 1)
    else if (text === "\t") {
      row += text
      col += TAB_CELLS - (col % TAB_CELLS)
    } else if (text === "\r") {
      if (probe === " " || (probe && line.startsWith(probe, step.index + 1))) kept += row.slice(0, -probe.length)
      row = ""
      probe = ""
      col = 0
    } else {
      const cells = charWidth(text.codePointAt(0) as number)
      const wraps = cells > 0 && col + cells > cols
      if (wraps) probe = text
      else if (cells > 0) probe = ""
      else if (probe) probe += text
      row += text
      col = wraps ? cells : col + cells
    }
  }
  return kept + row
}

export function terminalRows(
  raw: string,
  opts: { readonly cols?: number; readonly maxLineChars?: number } = {},
): string[] {
  return breakRowsOnCursorMotion(raw)
    .replace(ANSI_RE, (code) => (COLUMN_MOVE_RE.test(code) ? code : ""))
    .replace(LINE_END_RE, "\n")
    .split("\n")
    .map((line) => {
      const last =
        opts.cols && line.includes("\r") ? lastPaint(line, opts.cols) : line.slice(line.lastIndexOf("\r") + 1)
      return stripTerminalControls(last).slice(0, opts.maxLineChars)
    })
}
