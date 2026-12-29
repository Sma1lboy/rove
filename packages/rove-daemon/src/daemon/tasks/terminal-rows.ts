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

const PICTURE_CELL_RE = /\u{10EEEE}\p{M}*/gu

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
const LINE_EDIT_RE = /^\x1b\[(?:\d*[CDGP@]|0?K)$/
// biome-ignore lint/suspicious/noControlCharactersInRegex: raw terminal bytes are the point
const LINE_END_RE = /(?:\r|\x08|\x1b\[\d*[CDGKP@])*\n/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: raw terminal bytes are the point
const STEP_RE = /\x1b\[(\d*)([CDGKP@])|[\s\S]/gu
const TAB_CELLS = 8

const cellsOf = (glyph: string): number => charWidth(glyph.codePointAt(0) as number)

class PaintedRow {
  private glyphs: string[] = []
  private at = 0
  private owed = 0
  col = 0

  constructor(private readonly cols: number) {}

  private spanning(cells: number): number {
    let end = this.at
    for (let left = cells; left > 0 && end < this.glyphs.length; end++) left -= cellsOf(this.glyphs[end] as string) || 1
    return end - this.at
  }

  write(glyph: string, cells: number): void {
    if (cells === 0 && this.at > 0) this.glyphs[this.at - 1] += glyph
    else {
      this.glyphs.splice(this.at, this.spanning(cells), glyph)
      this.at++
    }
    this.owed = 0
    this.col += cells
  }

  back(): void {
    if (this.col === 0) return
    this.col--
    if (this.at === 0 || ++this.owed < (cellsOf(this.glyphs[this.at - 1] as string) || 1)) return
    this.at--
    this.owed = 0
  }

  edit(code: string, count: number): void {
    if (code === "K") this.glyphs.length = this.at
    else if (code === "P") this.glyphs.splice(this.at, this.spanning(count))
    else if (code === "@") {
      const right = this.glyphs.splice(this.at)
      this.glyphs.push(...Array<string>(Math.min(count, this.cols)).fill(" "), ...right.slice(0, this.cols))
    } else {
      this.at = code === "C" ? this.at + this.spanning(count) : this.glyphs.length
      this.col = code === "G" ? count - 1 : Math.max(0, code === "C" ? this.col + count : this.col - count)
    }
  }

  text(without = 0): string {
    return this.glyphs.slice(0, this.glyphs.length - without).join("")
  }
}

function lastPaint(line: string, cols: number): string {
  let kept = ""
  let row = new PaintedRow(cols)
  let probe = ""
  for (const step of line.matchAll(STEP_RE)) {
    const [text, count, code] = step
    if (code) row.edit(code, Number.parseInt(count ?? "", 10) || 1)
    else if (text === "\b") row.back()
    else if (text === "\r") {
      if (probe === " " || (probe && line.startsWith(probe, step.index + 1))) kept += row.text(1)
      row = new PaintedRow(cols)
      probe = ""
    } else {
      const cells = text === "\t" ? TAB_CELLS - (row.col % TAB_CELLS) : cellsOf(text)
      const wraps = cells > 0 && row.col + cells > cols
      if (wraps) row.col = 0
      if (wraps) probe = text
      else if (cells > 0) probe = ""
      else if (probe) probe += text
      row.write(text, cells)
    }
  }
  return kept + row.text()
}

export function terminalRows(
  raw: string,
  opts: { readonly cols?: number; readonly maxLineChars?: number } = {},
): string[] {
  return breakRowsOnCursorMotion(raw)
    .replace(PICTURE_CELL_RE, " ")
    .replace(ANSI_RE, (code) => (LINE_EDIT_RE.test(code) ? code : ""))
    .replace(LINE_END_RE, "\n")
    .split("\n")
    .map((line) => {
      const last =
        opts.cols && /[\r\b]/.test(line) ? lastPaint(line, opts.cols) : line.slice(line.lastIndexOf("\r") + 1)
      return stripTerminalControls(last).slice(0, opts.maxLineChars)
    })
}
