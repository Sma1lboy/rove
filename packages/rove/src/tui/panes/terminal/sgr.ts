import { parse } from "@ansi-tools/parser"

export type RGB = readonly [r: number, g: number, b: number]

export const ATTR = Object.freeze({
  BOLD: 1,
  DIM: 2,
  ITALIC: 4,
  UNDERLINE: 8,
  BLINK: 16,
  INVERSE: 32,
  HIDDEN: 64,
  STRIKETHROUGH: 128,
})

export interface Style {
  fg: RGB | undefined
  bg: RGB | undefined
  attributes: number
}

export interface Chunk {
  readonly text: string
  readonly fg?: RGB
  readonly bg?: RGB
  readonly attributes?: number
}

const EMPTY_STYLE: Style = Object.freeze({
  fg: undefined,
  bg: undefined,
  attributes: 0,
})

const BLACK: RGB = Object.freeze([0, 0, 0])

const SYSTEM_PALETTE: readonly RGB[] = [
  [21, 22, 30],
  [247, 118, 142],
  [158, 206, 106],
  [224, 175, 104],
  [122, 162, 247],
  [187, 154, 247],
  [125, 207, 255],
  [169, 177, 214],
  [65, 72, 104],
  [255, 137, 157],
  [158, 224, 68],
  [250, 186, 74],
  [141, 176, 255],
  [199, 169, 255],
  [164, 218, 255],
  [192, 202, 245],
]

const ANSI_256_PALETTE: readonly RGB[] = Array.from({ length: 256 }, (_, index) => {
  if (index < 16) return SYSTEM_PALETTE[index] ?? BLACK
  if (index < 232) {
    const i = index - 16
    const r = Math.floor(i / 36)
    const g = Math.floor((i / 6) % 6)
    const b = i % 6
    const step = (n: number) => (n === 0 ? 0 : 55 + 40 * n)
    return Object.freeze([step(r), step(g), step(b)] as const)
  }
  const gray = 8 + 10 * (index - 232)
  return Object.freeze([gray, gray, gray] as const)
})

export function ansi256ToRgb(index: number): RGB {
  if (index < 0 || index >= 256) return BLACK
  return ANSI_256_PALETTE[index] ?? BLACK
}

const SGR_SET_ATTR: Readonly<Record<number, number>> = {
  1: ATTR.BOLD,
  2: ATTR.DIM,
  3: ATTR.ITALIC,
  4: ATTR.UNDERLINE,
  5: ATTR.BLINK,
  6: ATTR.BLINK,
  7: ATTR.INVERSE,
  8: ATTR.HIDDEN,
  9: ATTR.STRIKETHROUGH,
}

const SGR_CLEAR_ATTR: Readonly<Record<number, number>> = {
  22: ATTR.BOLD | ATTR.DIM,
  23: ATTR.ITALIC,
  24: ATTR.UNDERLINE,
  25: ATTR.BLINK,
  27: ATTR.INVERSE,
  28: ATTR.HIDDEN,
  29: ATTR.STRIKETHROUGH,
}

function parseExtendedColor(params: readonly number[], i: number): { color?: RGB; step: number } {
  const sub = params[i + 1]
  if (sub === 5) return { color: ansi256ToRgb(params[i + 2] ?? 0), step: 3 }
  if (sub === 2) return { color: [params[i + 2] ?? 0, params[i + 3] ?? 0, params[i + 4] ?? 0], step: 5 }
  return { step: 1 }
}

function applySgr(prev: Style, rawParams: readonly string[]): Style {
  const params: number[] =
    rawParams.length === 0 ? [0] : rawParams.map((p) => (p === "" ? 0 : Number.parseInt(p, 10) || 0))
  let fg = prev.fg
  let bg = prev.bg
  let attr = prev.attributes
  let i = 0
  while (i < params.length) {
    const p = params[i]
    if (p === undefined) break
    if (p === 0) {
      fg = undefined
      bg = undefined
      attr = 0
    } else if (SGR_SET_ATTR[p] !== undefined) {
      attr |= SGR_SET_ATTR[p]
    } else if (SGR_CLEAR_ATTR[p] !== undefined) {
      attr &= ~SGR_CLEAR_ATTR[p]
    } else if (p >= 30 && p <= 37) {
      fg = ansi256ToRgb(p - 30)
    } else if (p >= 90 && p <= 97) {
      fg = ansi256ToRgb(p - 90 + 8)
    } else if (p === 39) {
      fg = undefined
    } else if (p >= 40 && p <= 47) {
      bg = ansi256ToRgb(p - 40)
    } else if (p >= 100 && p <= 107) {
      bg = ansi256ToRgb(p - 100 + 8)
    } else if (p === 49) {
      bg = undefined
    } else if (p === 38 || p === 48) {
      const ext = parseExtendedColor(params, i)
      if (ext.color !== undefined) {
        if (p === 38) fg = ext.color
        else bg = ext.color
      }
      i += ext.step
      continue
    }
    i += 1
  }
  return { fg, bg, attributes: attr }
}

function sgrParamsFromRaw(raw: string): string[] {
  let body = raw
  if (body.charCodeAt(0) === 0x1b) body = body.slice(2)
  else if (body.charCodeAt(0) === 0x9b) body = body.slice(1)
  if (body.endsWith("m")) body = body.slice(0, -1)
  return body.split(";")
}

export function parseAnsiLine(input: string, initial: Style = EMPTY_STYLE): { chunks: Chunk[]; endStyle: Style } {
  if (input.length === 0) return { chunks: [], endStyle: initial }
  const out: Chunk[] = []
  let style: Style = { ...initial }
  let buf = ""
  const flush = () => {
    if (buf.length === 0) return
    const c: Chunk = {
      text: buf,
      ...(style.fg ? { fg: style.fg } : {}),
      ...(style.bg ? { bg: style.bg } : {}),
      ...(style.attributes !== 0 ? { attributes: style.attributes } : {}),
    }
    out.push(c)
    buf = ""
  }
  const codes = parse(input)
  for (const code of codes) {
    if (code.type === "TEXT") {
      buf += code.raw
      continue
    }
    if (code.type === "CSI" && code.command === "m") {
      flush()
      style = applySgr(style, sgrParamsFromRaw(code.raw))
      continue
    }
    if (code.type === "OSC" && code.command === "8") {
      flush()
      const url = code.params[code.params.length - 1] ?? ""
      style = { ...style, attributes: url ? style.attributes | ATTR.UNDERLINE : style.attributes & ~ATTR.UNDERLINE }
    }
  }
  flush()
  return { chunks: out, endStyle: style }
}

export function parseAnsiSnapshot(input: string): Chunk[][] {
  const lines = input.split("\n")
  const rows: Chunk[][] = []
  let carry: Style = EMPTY_STYLE
  for (const line of lines) {
    const { chunks, endStyle } = parseAnsiLine(line, carry)
    rows.push(chunks)
    carry = endStyle
  }
  return rows
}
