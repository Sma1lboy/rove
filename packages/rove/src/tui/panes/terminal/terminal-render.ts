import { charWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { CursorPos } from "./pty"
import { ATTR, type Chunk, type RGB } from "./sgr"

export function isShellMissing(message: string): boolean {
  const m = message.toLowerCase()
  return m.includes("enoent") || m.includes("not found")
}

function cloneChunk(c: Chunk, text: string, attrs = c.attributes ?? 0): Chunk {
  return {
    text,
    ...(c.fg ? { fg: c.fg } : {}),
    ...(c.bg ? { bg: c.bg } : {}),
    ...(attrs !== 0 ? { attributes: attrs } : {}),
  }
}

export function chunkCellWidth(text: string): number {
  let w = 0
  const len = text.length
  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x20 && code <= 0x7e) {
      w += 1
    } else if (code >= 0x80) {
      const cp = text.codePointAt(i) as number
      w += charWidth(cp)
      if (cp > 0xffff) i += 1
    }
  }
  return w
}

export interface TerminalRenderColors {
  readonly foreground: RGB
  readonly background: RGB
}

function cursorChunk(source: Chunk, text: string, colors: TerminalRenderColors): Chunk {
  const attributes = (source.attributes ?? 0) & ~ATTR.INVERSE
  return {
    text,
    fg: source.bg ?? colors.background,
    bg: source.fg ?? colors.foreground,
    ...(attributes !== 0 ? { attributes } : {}),
  }
}

function overlayCursorRow(row: readonly Chunk[], x: number, colors: TerminalRenderColors): Chunk[] {
  const out: Chunk[] = []
  let col = 0
  let inserted = false

  for (const chunk of row) {
    if (inserted) {
      out.push(chunk)
      continue
    }
    const text = chunk.text
    const len = text.length
    let localCol = col
    let hitStart = -1
    let hitEnd = -1
    for (let i = 0; i < len; i++) {
      const code = text.charCodeAt(i)
      let step = 1
      let w: number
      if (code >= 0x20 && code <= 0x7e) {
        w = 1
      } else if (code < 0x20 || code === 0x7f) {
        w = 0
      } else {
        const cp = text.codePointAt(i) as number
        w = charWidth(cp)
        if (cp > 0xffff) step = 2
      }
      if (x >= localCol && x < localCol + w) {
        hitStart = i
        hitEnd = i + step
        break
      }
      localCol += w
      if (step === 2) i += 1
    }
    if (hitStart >= 0) {
      const before = text.slice(0, hitStart)
      const hitChar = text.slice(hitStart, hitEnd)
      const after = text.slice(hitEnd)
      if (before) out.push(cloneChunk(chunk, before))
      out.push(cursorChunk(chunk, hitChar || " ", colors))
      if (after) out.push(cloneChunk(chunk, after))
      inserted = true
    } else {
      out.push(chunk)
      col = localCol
    }
  }

  if (!inserted) {
    if (x > col) out.push({ text: " ".repeat(x - col) })
    out.push(cursorChunk({ text: " " }, " ", colors))
  }
  return out
}

export function overlayCursor(
  rows: readonly (readonly Chunk[])[],
  cursor: CursorPos | null,
  colors: TerminalRenderColors,
): readonly (readonly Chunk[])[] {
  if (!cursor) return rows
  return rows.map((row, y) => (y === cursor.y ? overlayCursorRow(row, cursor.x, colors) : row))
}

export function resolveInverseRow(row: readonly Chunk[], defaultFg: RGB, defaultBg: RGB): readonly Chunk[] {
  let out: Chunk[] | null = null
  for (let i = 0; i < row.length; i++) {
    const chunk = row[i] as Chunk
    const attributes = chunk.attributes ?? 0
    if ((attributes & ATTR.INVERSE) === 0) {
      if (out) out.push(chunk)
      continue
    }
    out ??= row.slice(0, i)
    const resolvedAttributes = attributes & ~ATTR.INVERSE
    out.push({
      text: chunk.text,
      fg: chunk.bg ?? defaultBg,
      bg: chunk.fg ?? defaultFg,
      ...(resolvedAttributes !== 0 ? { attributes: resolvedAttributes } : {}),
    })
  }
  return out ?? row
}

export function resolveInverseAttributes(
  rows: readonly (readonly Chunk[])[],
  defaultFg: RGB,
  defaultBg: RGB,
): readonly (readonly Chunk[])[] {
  return rows.map((row) => resolveInverseRow(row, defaultFg, defaultBg))
}

export function sealRowEndRow(row: readonly Chunk[], cols: number, defaultFg: RGB, defaultBg: RGB): readonly Chunk[] {
  if (cols <= 0 || row.length === 0) return row
  const lastColumn = cols - 1
  let col = 0
  for (let i = 0; i < row.length; i++) {
    const chunk = row[i] as Chunk
    const text = chunk.text
    const w = chunkCellWidth(text)
    if (col + w <= lastColumn) {
      col += w
      continue
    }
    const attrs = chunk.attributes ?? 0
    if (attrs === 0) return row
    const len = text.length
    for (let j = 0; j < len; j++) {
      const code = text.charCodeAt(j)
      let step = 1
      let cw: number
      if (code >= 0x20 && code <= 0x7e) {
        cw = 1
      } else if (code < 0x20 || code === 0x7f) {
        cw = 0
      } else {
        const cp = text.codePointAt(j) as number
        cw = charWidth(cp)
        if (cp > 0xffff) step = 2
      }
      if (col + cw <= lastColumn) {
        col += cw
        if (step === 2) j += 1
        continue
      }
      const ch = text.slice(j, j + step)
      const fg = chunk.fg ?? defaultFg
      const bg = chunk.bg ?? defaultBg
      const sealed: Chunk = (attrs & ATTR.INVERSE) !== 0 ? { text: ch, fg: bg, bg: fg } : { text: ch, fg, bg }

      const head = text.slice(0, j)
      const tail = text.slice(j + step)
      const rebuilt = row.slice(0, i)
      if (head) rebuilt.push(cloneChunk(chunk, head))
      rebuilt.push(sealed)
      if (tail) rebuilt.push(cloneChunk(chunk, tail))
      for (let k = i + 1; k < row.length; k++) rebuilt.push(row[k] as Chunk)
      return rebuilt
    }
  }
  return row
}

export function sealRowEndAttributes(
  rows: readonly (readonly Chunk[])[],
  cols: number,
  defaultFg: RGB,
  defaultBg: RGB,
): readonly (readonly Chunk[])[] {
  if (cols <= 0) return rows
  return rows.map((row) => sealRowEndRow(row, cols, defaultFg, defaultBg))
}

const TEXT_PRESENTATION: Readonly<Record<string, string>> = { "⏸": "‖", "⏹": "■", "⏺": "●" }
const EMOJI_PRONE = /[⏸⏹⏺]/u

export function textPresentationRow(
  row: readonly Chunk[],
  platform: NodeJS.Platform = process.platform,
): readonly Chunk[] {
  if (platform === "darwin" || !row.some((c) => EMOJI_PRONE.test(c.text))) return row
  return row.map((c) =>
    EMOJI_PRONE.test(c.text) ? { ...c, text: c.text.replace(/[⏸⏹⏺]/gu, (g) => TEXT_PRESENTATION[g] ?? g) } : c,
  )
}
