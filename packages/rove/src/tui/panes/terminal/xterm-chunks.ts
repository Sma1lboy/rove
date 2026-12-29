import type { TerminalStyleRewrite } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import { terminalDrawsKitty } from "../../lib/terminal-graphics"
import { ATTR, type Chunk, type RGB, ansi256ToRgb } from "./sgr"

const XTERM_COLOR_MODE_DEFAULT = 0
const XTERM_COLOR_MODE_PALETTE = 1 << 24
const XTERM_COLOR_MODE_RGB = 3 << 24

const ANSI_256_PACKED = Int32Array.from({ length: 256 }, (_, i) => {
  const rgb = ansi256ToRgb(i)
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
})

const EMPTY_CHUNKS: readonly Chunk[] = Object.freeze([])

type XtermCellLike = {
  getChars(): string
  getWidth(): number
  isFgDefault(): boolean
  isBgDefault(): boolean
  isFgPalette(): boolean
  isBgPalette(): boolean
  isFgRGB(): boolean
  isBgRGB(): boolean
  getFgColorMode(): number
  getBgColorMode(): number
  getFgColor(): number
  getBgColor(): number
  isAttributeDefault(): boolean
  isBold(): boolean | number
  isDim(): boolean | number
  isItalic(): boolean | number
  isUnderline(): boolean | number
  isBlink(): boolean | number
  isInverse(): boolean | number
  isInvisible(): boolean | number
  isStrikethrough(): boolean | number
}

function packRgb(rgb: readonly [number, number, number]): number {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
}

function unpackRgb(packed: number): RGB {
  return [(packed >> 16) & 0xff, (packed >> 8) & 0xff, packed & 0xff]
}

function cellFgPacked(cell: XtermCellLike): number {
  if (cell.isFgDefault()) return -1
  const mode = cell.getFgColorMode()
  const color = cell.getFgColor()
  if (mode === XTERM_COLOR_MODE_RGB || cell.isFgRGB()) return color & 0xffffff
  if (mode === XTERM_COLOR_MODE_PALETTE || cell.isFgPalette()) {
    return color >= 0 && color < 256 ? (ANSI_256_PACKED[color] as number) : 0
  }
  if (mode === XTERM_COLOR_MODE_DEFAULT) return -1
  return -1
}

function cellBgPacked(cell: XtermCellLike): number {
  if (cell.isBgDefault()) return -1
  const mode = cell.getBgColorMode()
  const color = cell.getBgColor()
  if (mode === XTERM_COLOR_MODE_RGB || cell.isBgRGB()) return color & 0xffffff
  if (mode === XTERM_COLOR_MODE_PALETTE || cell.isBgPalette()) {
    return color >= 0 && color < 256 ? (ANSI_256_PACKED[color] as number) : 0
  }
  if (mode === XTERM_COLOR_MODE_DEFAULT) return -1
  return -1
}

function cellAttributes(cell: XtermCellLike): number {
  if (cell.isAttributeDefault()) return 0
  let attrs = 0
  if (cell.isBold()) attrs |= ATTR.BOLD
  if (cell.isDim()) attrs |= ATTR.DIM
  if (cell.isItalic()) attrs |= ATTR.ITALIC
  if (cell.isUnderline()) attrs |= ATTR.UNDERLINE
  if (cell.isBlink()) attrs |= ATTR.BLINK
  if (cell.isInverse()) attrs |= ATTR.INVERSE
  if (cell.isInvisible()) attrs |= ATTR.HIDDEN
  if (cell.isStrikethrough()) attrs |= ATTR.STRIKETHROUGH
  return attrs
}

function findRewrite(
  fg: number,
  bg: number,
  styleRewrites: readonly TerminalStyleRewrite[] | undefined,
): TerminalStyleRewrite | undefined {
  if (!styleRewrites || styleRewrites.length === 0 || fg !== -1 || bg === -1) return undefined
  for (let i = 0; i < styleRewrites.length; i++) {
    const rewrite = styleRewrites[i] as TerminalStyleRewrite
    if (packRgb(rewrite.matchBackground) === bg) return rewrite
  }
  return undefined
}

function isSolidBlock(chars: string): boolean {
  return chars === "▀" || chars === "▄" || chars === "█"
}

function isVisibleCell(cell: XtermCellLike): boolean {
  const chars = cell.getChars()
  if (chars !== "" && chars !== " ") return true
  return !cell.isAttributeDefault() || !cell.isFgDefault() || !cell.isBgDefault()
}

const PLACEHOLDER = "\u{10EEEE}"

function cellText(cell: XtermCellLike): string {
  const chars = cell.getChars() || " "
  return chars.length > 1 && chars.startsWith(PLACEHOLDER) && !terminalDrawsKitty() ? " " : chars
}

let scratchCell: XtermCellLike | undefined

export type XtermLineLike = {
  length: number
  getCell(index: number, cell?: XtermCellLike): XtermCellLike | undefined
}

function getCellReusing(line: XtermLineLike, x: number): XtermCellLike | undefined {
  if (scratchCell === undefined) {
    const seeded = line.getCell(x)
    if (seeded) scratchCell = seeded
    return seeded
  }
  return line.getCell(x, scratchCell)
}

function findLastVisible(line: XtermLineLike, minLast: number): number {
  let last = Math.min(line.length - 1, minLast)
  for (let x = line.length - 1; x > last; x--) {
    const cell = getCellReusing(line, x)
    if (!cell || cell.getWidth() === 0) continue
    if (isVisibleCell(cell)) {
      last = x
      break
    }
  }
  return last
}

function buildChunk(text: string, fg: number, bg: number, attrs: number): Chunk {
  if (fg === -1 && bg === -1 && attrs === 0) return { text }
  const chunk: { text: string; fg?: RGB; bg?: RGB; attributes?: number } = { text }
  if (fg !== -1) chunk.fg = unpackRgb(fg)
  if (bg !== -1) chunk.bg = unpackRgb(bg)
  if (attrs !== 0) chunk.attributes = attrs
  return chunk
}

export function xtermLineToChunks(
  line: XtermLineLike,
  minLast = -1,
  styleRewrites?: readonly TerminalStyleRewrite[],
): Chunk[] {
  const last = findLastVisible(line, minLast)
  if (last === -1) return EMPTY_CHUNKS as Chunk[]

  const hasRewrites = styleRewrites !== undefined && styleRewrites.length > 0
  const out: Chunk[] = []
  let activeFg = -1
  let activeBg = -1
  let activeAttrs = 0
  let activeIsFill = false
  let buf = ""

  for (let x = 0; x <= last; x++) {
    const cell = getCellReusing(line, x)
    if (!cell || cell.getWidth() === 0) continue

    let fg: number
    let bg: number
    let attrs: number
    if (cell.isAttributeDefault() && cell.isFgDefault() && cell.isBgDefault()) {
      fg = -1
      bg = -1
      attrs = 0
    } else {
      fg = cellFgPacked(cell)
      bg = cellBgPacked(cell)
      attrs = cellAttributes(cell)
      if (hasRewrites && fg === -1 && bg !== -1) {
        const rewrite = findRewrite(fg, bg, styleRewrites)
        if (rewrite) {
          fg = packRgb(rewrite.foreground)
          bg = packRgb(rewrite.background)
        }
      }
    }

    if (fg !== activeFg || bg !== activeBg || attrs !== activeAttrs) {
      if (buf !== "") {
        out.push(buildChunk(buf, activeFg, activeBg, activeAttrs))
        buf = ""
      }
      activeFg = fg
      activeBg = bg
      activeAttrs = attrs
      activeIsFill = fg !== -1 && fg === bg
    }
    const chars = cellText(cell)
    buf += activeIsFill && isSolidBlock(chars) ? " " : chars
  }
  if (buf !== "") out.push(buildChunk(buf, activeFg, activeBg, activeAttrs))
  return out
}

export function xtermLineMatchesChunks(
  line: XtermLineLike | undefined,
  row: readonly Chunk[],
  minLast = -1,
  styleRewrites?: readonly TerminalStyleRewrite[],
): boolean {
  if (!line) return row.length === 0
  const last = findLastVisible(line, minLast)
  if (last === -1) return row.length === 0
  if (row.length === 0) return false

  const hasRewrites = styleRewrites !== undefined && styleRewrites.length > 0
  let chunkIndex = 0
  let textOffset = 0
  let chunk = row[0] as Chunk
  let chunkFg = chunk.fg ? packRgb(chunk.fg) : -1
  let chunkBg = chunk.bg ? packRgb(chunk.bg) : -1
  let chunkAttrs = chunk.attributes ?? 0
  let chunkIsFill = chunkFg !== -1 && chunkFg === chunkBg

  for (let x = 0; x <= last; x++) {
    const cell = getCellReusing(line, x)
    if (!cell || cell.getWidth() === 0) continue
    if (chunkIndex >= row.length) return false

    let fg: number
    let bg: number
    let attrs: number
    if (cell.isAttributeDefault() && cell.isFgDefault() && cell.isBgDefault()) {
      fg = -1
      bg = -1
      attrs = 0
    } else {
      fg = cellFgPacked(cell)
      bg = cellBgPacked(cell)
      attrs = cellAttributes(cell)
      if (hasRewrites && fg === -1 && bg !== -1) {
        const rewrite = findRewrite(fg, bg, styleRewrites)
        if (rewrite) {
          fg = packRgb(rewrite.foreground)
          bg = packRgb(rewrite.background)
        }
      }
    }

    if (fg !== chunkFg || bg !== chunkBg || attrs !== chunkAttrs) return false

    const raw = cellText(cell)
    const text = chunkIsFill && isSolidBlock(raw) ? " " : raw
    if (text.length === 1) {
      if (chunk.text.charCodeAt(textOffset) !== text.charCodeAt(0)) return false
      textOffset += 1
    } else {
      if (!chunk.text.startsWith(text, textOffset)) return false
      textOffset += text.length
    }
    if (textOffset === chunk.text.length) {
      chunkIndex++
      textOffset = 0
      if (chunkIndex < row.length) {
        chunk = row[chunkIndex] as Chunk
        chunkFg = chunk.fg ? packRgb(chunk.fg) : -1
        chunkBg = chunk.bg ? packRgb(chunk.bg) : -1
        chunkAttrs = chunk.attributes ?? 0
        chunkIsFill = chunkFg !== -1 && chunkFg === chunkBg
      }
    } else if (textOffset > chunk.text.length) {
      return false
    }
  }
  return chunkIndex === row.length && textOffset === 0
}
