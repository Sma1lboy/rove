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
const ADDRESS_TOKEN = /^[\w\-./?=&#%~+:@]+$/
const ADDRESSISH = /[\d/?=&#%~:@]|\w[._-]\w/
const LIST_MARK = /^(?:[-+*]|\d+[.)])$/
const FRAME = /[\u2500-\u257f|]/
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

const isFrame = (ch: string): boolean => ch === " " || FRAME.test(ch)

const trimEnd = (row: Glyph[]): Glyph[] => {
  let n = row.length
  while (n > 0 && row[n - 1]?.ch === " ") n--
  return row.slice(0, n)
}

function carriesOn(text: string, line: Glyph[], row: Glyph[], next: Glyph[], cols: number, y: number): boolean {
  const last = trimEnd(row).at(-1)
  const url = /https?:\/\/[^\s\u2500-\u257f|]*$/i.exec(text)
  if (!last || last.x + last.w !== cols || !url) return false
  let offset = 0
  let linkY = y
  for (const g of line) {
    offset += g.ch.length
    if (offset > url.index) {
      linkY = g.y
      break
    }
  }
  const linkStart = line.find((g) => g.y === linkY && !isFrame(g.ch))
  const indent = linkStart?.x ?? 0
  const at = next.findIndex((g) => !isFrame(g.ch))
  const first = next[at]
  if (!first || first.x < indent || first.x >= cols / 2) return false
  const content = next
    .slice(at)
    .map((g) => g.ch)
    .join("")
    .trimEnd()
  const gap = content.indexOf(" ")
  const token = gap < 0 ? content : content.slice(0, gap)
  const tail = gap < 0 ? "" : content.slice(gap).trim()
  if (!ADDRESS_TOKEN.test(token) || LIST_MARK.test(token)) return false
  if (tail && !ADDRESSISH.test(token)) return false
  return true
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
        line,
        line.filter((g) => g.y === r),
        row,
        cols,
        r,
      )
    )
      line = trimEnd(line).concat(row.slice(row.findIndex((g) => !isFrame(g.ch))))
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
