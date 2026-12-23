import { type Steps, atOnce } from "./steps.ts"

export const TEXT_ENCODINGS = [
  "utf-8",
  "gb18030",
  "big5",
  "shift_jis",
  "euc-kr",
  "windows-1252",
  "utf-16le",
  "utf-16be",
] as const
export type TextEncoding = (typeof TEXT_ENCODINGS)[number]

export const isTextEncoding = (name: unknown): name is TextEncoding => TEXT_ENCODINGS.includes(name as TextEncoding)

const MISSING_SHOWN = 10
const ASTRAL_BASE = 0x10000
const BIG5_USUAL = [
  [0xa4, 0x51],
  [0xa4, 0xca],
] as const

const decoder = (encoding: TextEncoding) => new TextDecoder(encoding, { fatal: true, ignoreBOM: true })

type Table = Uint32Array

const tables = new Map<TextEncoding, Table>()

function tableFor(encoding: TextEncoding): Table {
  const known = tables.get(encoding)
  if (known) return known
  const table = new Uint32Array(ASTRAL_BASE)
  const from = decoder(encoding)
  const add = (...bytes: number[]) => {
    let char: string
    try {
      char = from.decode(Uint8Array.from(bytes))
    } catch {
      return
    }
    const at = char.charCodeAt(0)
    if (char.length === 1 && table[at] === 0) table[at] = bytes.reduce((all, byte) => all * 256 + byte, 0)
  }
  const pairs = (first: number, last: number) => {
    for (let a = first; a <= last; a++) for (let b = 0x40; b < 0xff; b++) add(a, b)
  }
  for (let a = 1; a < 0x80; a++) add(a)
  if (encoding === "big5") {
    for (const [a, b] of BIG5_USUAL) add(a, b)
    pairs(0xa1, 0xfe)
  }
  if (encoding === "shift_jis") {
    pairs(0x81, 0xec)
    pairs(0xfa, 0xfe)
  }
  if (encoding !== "windows-1252") pairs(0x81, 0xfe)
  for (let a = 0x80; a < 256; a++) add(a)
  if (encoding === "gb18030")
    for (let a = 0x81; a < 0x85; a++)
      for (let b = 0x30; b < 0x3a; b++)
        for (let c = 0x81; c < 0xff; c++) for (let d = 0x30; d < 0x3a; d++) add(a, b, c, d)
  tables.set(encoding, table)
  return table
}

function gbAstral(point: number): number {
  let rest = point - ASTRAL_BASE
  const d = 0x30 + (rest % 10)
  rest = Math.floor(rest / 10)
  const c = 0x81 + (rest % 126)
  rest = Math.floor(rest / 126)
  return ((0x90 + Math.floor(rest / 10)) * 256 + 0x30 + (rest % 10)) * 65536 + c * 256 + d
}

export type Encoded = { readonly bytes: Buffer } | { readonly missing: readonly string[] }

function encodeByTable(text: string, encoding: TextEncoding): Encoded {
  const table = tableFor(encoding)
  const bytes = Buffer.allocUnsafe(text.length * (encoding === "gb18030" ? 4 : 2))
  const missing = new Set<string>()
  let length = 0
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    let code = table[unit] as number
    if (code === 0) {
      const point = text.codePointAt(i) as number
      const wide = point >= ASTRAL_BASE
      if (wide && encoding === "gb18030") code = gbAstral(point)
      else if (missing.size < MISSING_SHOWN) missing.add(String.fromCodePoint(point))
      if (wide) i++
    }
    if (code > 0xffffff) bytes[length++] = code >>> 24
    if (code > 0xffff) bytes[length++] = code >>> 16
    if (code > 0xff) bytes[length++] = code >>> 8
    bytes[length++] = code
  }
  return missing.size > 0 ? { missing: [...missing] } : { bytes: bytes.subarray(0, length) }
}

export function encodeText(text: string, encoding: TextEncoding = "utf-8"): Encoded {
  if (encoding === "utf-8") return { bytes: Buffer.from(text, "utf8") }
  if (encoding !== "utf-16le" && encoding !== "utf-16be") return encodeByTable(text, encoding)
  const bytes = Buffer.from(text, "utf16le")
  return { bytes: encoding === "utf-16be" ? bytes.swap16() : bytes }
}

function markedEncoding(bytes: Uint8Array): TextEncoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le"
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be"
  return "utf-8"
}

export type Decoded =
  | { readonly text: string; readonly encoding: TextEncoding }
  | { readonly readOnly: "binary" | "encoding" }

export function* decoding(bytes: Buffer, asked?: TextEncoding): Steps<Decoded> {
  const encoding = asked ?? markedEncoding(bytes)
  const wide = encoding === "utf-16le" || encoding === "utf-16be"
  if (!wide && bytes.includes(0)) return { readOnly: "binary" }
  let text: string
  try {
    text = decoder(encoding).decode(bytes)
  } catch {
    return { readOnly: "encoding" }
  }
  if (wide && text.includes("\0")) return { readOnly: "binary" }
  if (encoding === "utf-8") return { text, encoding }
  yield
  const back = encodeText(text, encoding)
  yield
  return "bytes" in back && back.bytes.equals(bytes) ? { text, encoding } : { readOnly: "encoding" }
}

export const decodeText = (bytes: Buffer, asked?: TextEncoding): Decoded => atOnce(decoding(bytes, asked))
