/**
 * http(s) links in a terminal, read across rows as the eye reads them. xterm's web-links addon joins only rows the
 * terminal wrapped itself; Claude Code breaks a long line on its own (CR, then down and an indent), so a link it broke
 * opened cut at the break. Here a link that runs to the row's last column also goes on after the next row's indent.
 */

import type { IBufferRange, ILinkProvider, Terminal } from "@xterm/xterm"

/** The slice of xterm's buffer this reads (`term.buffer.active`). */
export interface Rows {
  readonly length: number
  getLine(
    y: number,
  ):
    | { readonly isWrapped: boolean; getCell(x: number): { getChars(): string; getWidth(): number } | undefined }
    | undefined
}

// @xterm/addon-web-links' pattern, which also stops at CJK punctuation: Chinese prose ends a link with 。or ，.
const URL_RE =
  /https?:\/\/[^\s"'!*(){}|\\^<>`\u3000-\u303f\uff00-\uffef]*[^\s"':,.!?{}|\\^~[\]`()<>\u3000-\u303f\uff00-\uffef]/gi
/** How the next row of a broken link starts, after its indent. */
const GOES_ON = /^[\w\-./?=&#%~+:@]/
/** How far up and down a link is looked for. */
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

/**
 * The next row carries on this one's link: the link fills the row to its last column and the next row, after its
 * indent, starts with link characters. ponytail: a link that ends exactly at the last column above an indented line
 * of plain words is joined to them; an OSC 8 link (most of Claude Code's) is not read here at all.
 */
function carriesOn(text: string, row: Glyph[], next: Glyph[], cols: number): boolean {
  const last = trimEnd(row).at(-1)
  if (!last || last.x + last.w !== cols || !/https?:\/\/\S*$/i.test(text)) return false
  const first = next.find((g) => g.ch !== " ")
  return first !== undefined && first.x < cols / 2 && GOES_ON.test(first.ch)
}

/** The links on row `y` (0-based), each with the cells it covers, possibly on rows above and below. */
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
  // String index → glyph: a glyph can be two UTF-16 units (an emoji).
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

export function linkProvider(term: Terminal, open: (uri: string) => void): ILinkProvider {
  return {
    provideLinks(y, done) {
      const links = linksAt(term.buffer.active, term.cols, y - 1)
      done(links.length ? links.map((l) => ({ ...l, activate: () => open(l.text) })) : undefined)
    },
  }
}
