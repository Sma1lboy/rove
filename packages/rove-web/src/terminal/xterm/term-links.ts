import type { IBufferRange, ILinkProvider, Terminal } from "@xterm/xterm"

export interface Rows {
  readonly length: number
  getLine(
    y: number,
  ):
    | { readonly isWrapped: boolean; getCell(x: number): { getChars(): string; getWidth(): number } | undefined }
    | undefined
}

const URL_RE =
  /https?:\/\/[^\s"'!*(){}|\\^<>`\u3000-\u303f\uff00-\uffef]*[^\s"':,.!?{}|\\^~[\]`()<>\u3000-\u303f\uff00-\uffef]/gi
const GOES_ON = /^[\w\-./?=&#%~+:@]/
const SPAN = 8

interface Glyph {
  readonly ch: string
  readonly x: number
  readonly y: number
  readonly w: number
}

function glyphs(rows: Rows, y: number, cols: number): Glyph[] {
  const line = rows.getLine(y)
  const out: Glyph[] = []
  for (let x = 0; x < cols; x++) {
    const cell = line?.getCell(x)
    const w = cell?.getWidth() ?? 1
    if (w > 0) out.push({ ch: cell?.getChars() || " ", x, y, w })
  }
  return out
}

const trimEnd = (row: Glyph[]): Glyph[] => {
  let n = row.length
  while (n > 0 && row[n - 1]?.ch === " ") n--
  return row.slice(0, n)
}

function carriesOn(text: string, row: Glyph[], next: Glyph[], cols: number): boolean {
  const last = trimEnd(row).at(-1)
  if (!last || last.x + last.w !== cols || !/https?:\/\/\S*$/i.test(text)) return false
  const first = next.find((g) => g.ch !== " ")
  return first !== undefined && first.x < cols / 2 && GOES_ON.test(first.ch)
}

export function linksAt(rows: Rows, cols: number, y: number): { text: string; range: IBufferRange }[] {
  const from = Math.max(0, y - SPAN)
  const to = Math.min(rows.length - 1, y + SPAN)
  let line: Glyph[] = glyphs(rows, from, cols)
  for (let r = from; r < to; r++) {
    const row = glyphs(rows, r + 1, cols)
    const text = line.map((g) => g.ch).join("")
    if (rows.getLine(r + 1)?.isWrapped) line = line.concat(row)
    else if (
      carriesOn(
        text,
        line.filter((g) => g.y === r),
        row,
        cols,
      )
    )
      line = trimEnd(line).concat(row.slice(row.findIndex((g) => g.ch !== " ")))
    else if (r >= y) break
    else line = row
  }
  const at: number[] = []
  let text = ""
  for (const g of line) {
    at.push(text.length)
    text += g.ch
  }
  const glyphAt = (i: number): Glyph | undefined => {
    let n = 0
    while (n + 1 < at.length && (at[n + 1] ?? Number.POSITIVE_INFINITY) <= i) n++
    return line[n]
  }
  const links: { text: string; range: IBufferRange }[] = []
  for (const m of text.matchAll(URL_RE)) {
    const start = glyphAt(m.index)
    const end = glyphAt(m.index + m[0].length - 1)
    if (!start || !end || start.y > y || end.y < y) continue
    links.push({
      text: m[0],
      range: { start: { x: start.x + 1, y: start.y + 1 }, end: { x: end.x + end.w, y: end.y + 1 } },
    })
  }
  return links
}

export function forgetHover(term: Terminal): void {
  const { linkifier } =
    (term as unknown as { _core?: { linkifier?: { _lastBufferCell?: unknown; _activeLine?: number } } })._core ?? {}
  if (linkifier) Object.assign(linkifier, { _lastBufferCell: undefined, _activeLine: -1 })
}

export function linkProvider(term: Terminal, open: (uri: string) => void): ILinkProvider {
  return {
    provideLinks(y, done) {
      const links = linksAt(term.buffer.active, term.cols, y - 1)
      done(links.length ? links.map((l) => ({ ...l, activate: () => open(l.text) })) : undefined)
    },
  }
}
